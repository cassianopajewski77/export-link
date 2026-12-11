// Teste do salvamento automático (a cada 7 minutos) com o Supabase falso, sem internet.
// Uso: node testes/teste_salvar_auto.js
// O relógio da página é adiantado com page.clock: documento sem alteração não é regravado;
// proforma e invoice alteradas são salvas sozinhas na nuvem (tabela documentos) e o aviso aparece.
const {chromium} = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const WEB = path.join(__dirname, "..", "web");
const falhas = []; const confere = (cond, msg) => { console.log((cond ? "OK   " : "FALHA") + " " + msg); if(!cond) falhas.push(msg); };

const K = "4b415a49-0000-4000-8000-000000000001", NUM = "KZCN-001/26";
const semente = {
  tabelas: {
    empresas: [{id: K, nome: "Kapazi", razao_social: "Kapazi Ind.", slug: "kapazi", prefixo: "KZ", contas: [], padroes: {}, storage_legado: false}],
    membros: [{email: "ana@kapazi.com.br", empresa_id: K, papel: "admin", ativo: true}],
    plataforma_admins: [], clientes: [{empresa_id: K, cod: "NV0001", nome: "Cliente Nandu", origem: "base", ativo: true}],
    produtos: [], tabelas_preco: [], precos: [], embalagens: [], documentos: [], arquivos: []
  },
  storage: {arquivos: {}}
};
const rascunho = {cliente: {cod: "NV0001", empresa: "Cliente Nandu", direccion: "", doc: "", contacto: "", emailtel: ""},
  pf: {numero: NUM, numeroManual: true, emitido: false, fecha: "2026-12-11", incoterm: "FOB", moneda: "USD", modal: "Marítimo", embarque: "", destino: "", pago: "", plazo: "", validez: "30 días"},
  itens: [{cod: "160301", descPT: "", desc: "ACQUA KAP", ncm: "", umTab: "", unidade: "PIEZA", fator: 1, baseFator: "", precoTab: 10, precoManual: 0, qtd: 5}], obs: "obs"};
const invRasc = {numero: NUM, proforma: NUM, fecha: "2026-12-11", exp: {}, imp: {cod: "NV0001", empresa: "Cliente Nandu"}, incoterm: "FOB", moneda: "USD", itens: [{cod: "160301", desc: "ACQUA KAP", ncm: "", unidade: "PIEZA", qtd: 5, preco: 10}], obs: ""};

const srv = http.createServer((req, res) => {
  const p = path.join(WEB, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if(!p.startsWith(WEB) || !fs.existsSync(p) || fs.statSync(p).isDirectory()){ res.writeHead(404); return res.end("404"); }
  res.writeHead(200, {"Content-Type": p.endsWith(".html") ? "text/html; charset=utf-8" : p.endsWith(".js") ? "application/javascript" : p.endsWith(".css") ? "text/css" : "application/octet-stream"});
  fs.createReadStream(p).pipe(res);
}).listen(0);

const docNuvem = (pg, tipo) => pg.evaluate(t => { const d = (FAKE_DB.tabelas.documentos || []).find(x => x.tipo === t); return d ? d.dados : null; }, tipo);
const MIN = 60000;
// adianta o relógio como se a pessoa estivesse usando o sistema (senão a sessão sai sozinha com 20 min)
async function passar(pg, ms){ for(let f = 0; f < ms; f += MIN){ await pg.evaluate(() => SESSAO_SEG.marcar()); await pg.clock.runFor(Math.min(MIN, ms - f)); } }

(async () => {
  const base = `http://localhost:${srv.address().port}`;
  const nav = await chromium.launch();
  try{
    const ctx = await nav.newContext({viewport: {width: 1366, height: 800}});
    await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());
    await ctx.route(/cdn\.jsdelivr\.net\/npm\/@supabase/, r => r.fulfill({contentType: "application/javascript", body: fs.readFileSync(path.join(__dirname, "fake-supabase.js"))}));
    await ctx.addInitScript(s => { window.FAKE_DB = {tabelas: s.tabelas, storage: s.storage, chamadas: []}; }, semente);
    const pg = await ctx.newPage();
    const erros = []; pg.on("pageerror", e => erros.push(e.message)); pg.on("dialog", d => d.accept());
    await pg.clock.install();
    await pg.goto(base + "/index.html");
    await pg.evaluate(([r, i]) => { localStorage.setItem("fake_sess", JSON.stringify({user: {email: "ana@kapazi.com.br"}}));
      localStorage.setItem("el_ultima_atividade", String(Date.now())); localStorage.setItem("pf_rascunho", JSON.stringify(r)); localStorage.setItem("inv_rascunho", JSON.stringify(i)); }, [rascunho, invRasc]);
    await pg.goto(base + "/gerador.html");
    await pg.waitForFunction(() => document.querySelector(".ponte-user") && typeof autoSalvar === "function", null, {timeout: 20000});
    confere(/7 min/.test(await pg.textContent("#autoSalvo")), "aviso do salvamento automático aparece na barra de abas");

    // 1) rascunho só aberto, sem alteração: nada é gravado
    await passar(pg, 7 * MIN + 1000); await pg.waitForTimeout(300);
    confere(!(await docNuvem(pg, "proforma")) && !(await docNuvem(pg, "invoice")), "sem alteração: nada é salvo depois de 7 min");

    // 2) altera a proforma: antes de 7 min não salva, depois salva
    await pg.fill('[data-k="pf.destino"]', "Puerto de Asunción");
    await passar(pg, 3 * MIN); await pg.waitForTimeout(200);
    confere(!(await docNuvem(pg, "proforma")), "alteração não é salva antes de completar 7 min");
    await passar(pg, 4 * MIN + 1000);
    await pg.waitForFunction(() => /Salvo automaticamente/.test(document.getElementById("autoSalvo").textContent), null, {timeout: 5000}).catch(() => {});
    const pf = await docNuvem(pg, "proforma");
    confere(pf && pf.pf && pf.pf.destino === "Puerto de Asunción", "proforma alterada foi salva sozinha na nuvem");
    confere(/Salvo automaticamente às \d\d:\d\d/.test(await pg.textContent("#autoSalvo")), "barra mostra 'Salvo automaticamente às HH:MM'");
    confere(await pg.evaluate(n => !!(JSON.parse(localStorage.getItem("pf_salvas") || "{}")[n]), NUM), "proforma também ficou salva no navegador");

    // 3) nada mudou desde o salvamento: não regrava
    const chamadas = await pg.evaluate(() => FAKE_DB.chamadas.length);
    await passar(pg, 7 * MIN + 1000); await pg.waitForTimeout(300);
    confere(await pg.evaluate(() => FAKE_DB.chamadas.length) === chamadas, "sem nova alteração: a rodada seguinte não grava nada");

    // 4) invoice alterada também é salva
    await pg.click('nav.modos [data-modo="inv"]');
    await pg.fill('[data-i="docTransporte"]', "BL-123");
    await passar(pg, 7 * MIN + 1000);
    await pg.waitForFunction(() => (FAKE_DB.tabelas.documentos || []).some(x => x.tipo === "invoice"), null, {timeout: 5000}).catch(() => {});
    const iv = await docNuvem(pg, "invoice");
    confere(iv && iv.docTransporte === "BL-123", "invoice alterada foi salva sozinha na nuvem");

    // 5) salvou à mão: a rodada automática não grava de novo
    await pg.fill('[data-i="docTransporte"]', "BL-456");
    await pg.evaluate(() => salvarInvoice(true)); await pg.waitForTimeout(500);
    const c2 = await pg.evaluate(() => FAKE_DB.chamadas.length);
    await passar(pg, 7 * MIN + 1000); await pg.waitForTimeout(300);
    confere(await pg.evaluate(() => FAKE_DB.chamadas.length) === c2, "depois do Salvar manual, sem alteração, não salva de novo");
    confere((await docNuvem(pg, "invoice")).docTransporte === "BL-456", "Salvar manual continua funcionando");

    if(process.env.SHOT){ await pg.click('nav.modos [data-modo="pf"]'); await pg.screenshot({path: process.env.SHOT, clip: {x: 0, y: 0, width: 1366, height: 260}}); }
    confere(!erros.length, "sem erros de JavaScript" + (erros.length ? ": " + erros.join(" | ") : ""));
  } finally { await nav.close(); srv.close(); }
  console.log(falhas.length ? `\n${falhas.length} falha(s)` : "\nTudo certo.");
  process.exit(falhas.length ? 1 : 0);
})();
