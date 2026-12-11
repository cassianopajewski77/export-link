// Teste do botão "Atualizar preços" (aba Lista de preço) com o Supabase falso, sem internet.
// Uso: LIBS=<pasta node_modules com exceljs> [ATACADO=<planilha real .xlsx>] [SHOT=print.png] node testes/teste_atualizar_precos.js
// Monta uma planilha de exportação (título, cabeçalho na linha 3, linhas de grupo, preço em texto "1.234,50"),
// confere a prévia (alterados, novos, que saem), grava, recarrega e confere a tabela nova; depois:
// usuário de consulta não pode, falha no meio mantém a tabela antiga, outra empresa não é afetada,
// planilha em reais (ATACADO) dispara o aviso de mudança grande.
const {chromium} = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os");
const LIBS = process.env.LIBS, ExcelJS = require(path.join(LIBS, "exceljs"));
const WEB = path.join(__dirname, "..", "web");
// abre o menu do topo que tem o item e clica no item
const menuItem = async (pg, sel) => { await pg.click(`header.top .menu:has(${sel}) > .menu-bt`); await pg.click(`header.top ${sel}`); };
const falhas = []; const confere = (cond, msg) => { console.log((cond ? "OK   " : "FALHA") + " " + msg); if(!cond) falhas.push(msg); };

const K = "4b415a49-0000-4000-8000-000000000001", B = "b0b0b0b0-0000-4000-8000-000000000002";
const preco = (emp, tab, linha, cod, descricao, um, preco_fcl) => ({empresa_id: emp, tabela_id: tab, linha, cod, descricao, um, preco_fcl, ncm: "39181000", origem: "NACIONAL"});
const semente = {
  tabelas: {
    empresas: [
      {id: K, nome: "Kapazi", razao_social: "Kapazi Ind.", slug: "kapazi", prefixo: "KZ", contas: [], padroes: {}, storage_legado: false},
      {id: B, nome: "Exportadora Teste", razao_social: "Exportadora Teste", slug: "teste", prefixo: "ET", contas: [], padroes: {}, storage_legado: false}],
    membros: [{email: "ana@kapazi.com.br", empresa_id: K, papel: "usuario", ativo: true}, {email: "leo@kapazi.com.br", empresa_id: K, papel: "consulta", ativo: true},
      {email: "bia@teste.com", empresa_id: B, papel: "admin", ativo: true}],
    plataforma_admins: [], clientes: [], produtos: [], embalagens: [], documentos: [], arquivos: [],
    tabelas_preco: [{id: 1, empresa_id: K, nome: "TABELA 2026", vigente: true, importado_em: "2026-10-21T17:17:09Z"}, {id: 2, empresa_id: B, nome: "TABELA B", vigente: true, importado_em: "2026-11-01T10:00:00Z"}],
    precos: [
      preco(K, 1, 1, "160301", "ACQUA KAP CINZA", "KT", 10),
      preco(K, 1, 2, "160303", "ACQUA KAP PRETO", "KT", 10),
      preco(K, 1, 3, "AFDG0101", "TAPETE ANTIFADIGA", "PC", 20),
      preco(K, 1, 4, "SAI001", "PRODUTO QUE SAI", "UN", 5),
      preco(K, 1, 5, "X1603010", "CAPACHO", "M2", 1200),
      preco(B, 2, 1, "SEGREDO1", "PRODUTO SÓ DA EMPRESA B", "UN", 777)]
  },
  storage: {arquivos: {}}
};

async function planilhaExportacao(arq){
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("FCL");
  wb.addWorksheet("Capa").addRow(["nada aqui"]);
  ws.addRow(["TABELA DE PREÇO EXPORTAÇÃO 2027"]);
  ws.addRow([]);
  ws.addRow(["CÓDIGO", "DESCRIÇÃO", "U.M", "PREÇO TABELA BRL", "PREÇO FCL", "NCM", "ORIGEM"]);
  ws.addRow([null, "ACQUA KAP", null, null, null, null, null]);                       // linha de grupo
  ws.addRow([160301, "ACQUA KAP CINZA", "KT", 55.9, 10.5, "3918.10.00", "NACIONAL"]);   // código numérico, +5%
  ws.addRow(["160303", "ACQUA KAP PRETO", "KT", 55.9, 10, "3918.10.00", "NACIONAL"]);   // igual
  ws.addRow(["AFDG0101", "TAPETE ANTIFADIGA", "PC", 129.9, {formula: "20*1.1", result: 22}, "3918.10.00", "NACIONAL"]);   // fórmula, +10%
  ws.addRow(["X1603010", "CAPACHO", "M2", 5000, "1.234,50", "3918.10.00", "IMPORTADO"]);   // texto BR, +2,9%
  ws.addRow(["NOVO01", "PRODUTO NOVO", "UN", 10, 3.25, "3918.10.00", "NACIONAL"]);
  ws.addRow([]);
  await wb.xlsx.writeFile(arq);
}

const srv = http.createServer((req, res) => {
  const p = path.join(WEB, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if(!p.startsWith(WEB) || !fs.existsSync(p) || fs.statSync(p).isDirectory()){ res.writeHead(404); return res.end("404"); }
  res.writeHead(200, {"Content-Type": p.endsWith(".html") ? "text/html; charset=utf-8" : p.endsWith(".js") ? "application/javascript" : p.endsWith(".css") ? "text/css" : "application/octet-stream"});
  fs.createReadStream(p).pipe(res);
}).listen(0);

async function entrar(nav, base, email, extra){
  const ctx = await nav.newContext({viewport: {width: 1366, height: 900}});
  await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  await ctx.route(/cdn\.jsdelivr\.net\/npm\/@supabase/, r => r.fulfill({contentType: "application/javascript", body: fs.readFileSync(path.join(__dirname, "fake-supabase.js"))}));
  await ctx.route(/cdnjs\.cloudflare\.com\/.*exceljs/, r => r.fulfill({contentType: "application/javascript", body: fs.readFileSync(path.join(LIBS, "exceljs/dist/exceljs.min.js"))}));
  await ctx.addInitScript(s => { window.FAKE_DB = {tabelas: s.tabelas, storage: s.storage, chamadas: [], ...(s.extra || {})}; }, {...semente, extra});
  const pg = await ctx.newPage();
  const erros = [], alertas = []; pg.on("pageerror", e => erros.push(e.message));
  pg.on("dialog", d => { alertas.push(d.message()); d.accept(); });
  await pg.goto(base + "/index.html");
  await pg.evaluate(e => { localStorage.setItem("fake_sess", JSON.stringify({user: {email: e}})); localStorage.setItem("el_ultima_atividade", String(Date.now())); }, email);
  await pg.goto(base + "/gerador.html");
  await pg.waitForFunction(() => document.querySelector(".ponte-user"), null, {timeout: 20000});
  await menuItem(pg, '[data-modo-menu=\"lista\"]');
  return {ctx, pg, erros, alertas};
}
const resumo = pg => pg.$$eval("#atuCorpo table.items:first-of-type tr", trs => Object.fromEntries(trs.map(tr => [tr.cells[0].textContent.trim(), parseInt(tr.cells[1].textContent)])));
const tabelasDe = (pg, emp) => pg.evaluate(e => FAKE_DB.tabelas.tabelas_preco.filter(t => t.empresa_id === e).map(t => ({id: t.id, nome: t.nome, vigente: t.vigente})), emp);

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atu-")), arq = path.join(tmp, "Tabela FCL 2027.xlsx");
  await planilhaExportacao(arq);
  const base = `http://localhost:${srv.address().port}`;
  const nav = await chromium.launch();
  try{
    // 1) usuário comum: prévia, gravação e recarga
    let s = await entrar(nav, base, "ana@kapazi.com.br");
    await s.pg.click("#lpAtualizar");
    confere(await s.pg.isVisible("#dlgAtu"), "botão Atualizar preços abre o diálogo");
    await s.pg.setInputFiles("#atuArq", arq);
    await s.pg.waitForSelector("#atuCorpo select", {timeout: 10000});
    const cols = await s.pg.$$eval("#atuCorpo select", ss => ss.map(x => x.options[x.selectedIndex].text));
    confere(cols[0] === "FCL", `escolhe sozinho a aba com preço (${cols[0]})`);
    confere(/CÓDIGO/.test(cols[1]) && /PREÇO FCL/.test(cols[4]) && /U\.M/.test(cols[3]) && /NCM/.test(cols[5]), `acha as colunas (código=${cols[1]}, preço=${cols[4]})`);
    confere(await s.pg.inputValue("#atuNome") === "TABELA DE PREÇO EXPORTAÇÃO 2027", "nome da tabela vem do título da planilha");
    let r = await resumo(s.pg);
    confere(r["Produtos na planilha"] === 5, `5 produtos (linha de grupo e em branco ignoradas): ${r["Produtos na planilha"]}`);
    confere(r["Preço alterado"] === 3 && r["Produtos novos"] === 1 && r["Saem da tabela"] === 1 && r["Sem preço"] === 0, `prévia: ${JSON.stringify(r)}`);
    confere(!(await s.pg.textContent("#atuCorpo")).includes("Atenção"), "sem aviso de mudança grande");
    if(process.env.SHOT) await s.pg.screenshot({path: process.env.SHOT});
    await Promise.all([s.pg.waitForNavigation({timeout: 20000}), s.pg.click("#atuOk")]);
    await s.pg.waitForFunction(() => document.querySelector(".ponte-user"), null, {timeout: 20000});
    let t = await tabelasDe(s.pg, K);
    confere(t.length === 2 && t.filter(x => x.vigente).length === 1 && t.find(x => x.vigente).nome === "TABELA DE PREÇO EXPORTAÇÃO 2027", `tabela nova vigente, antiga guardada (${JSON.stringify(t)})`);
    const ps = await s.pg.evaluate(id => FAKE_DB.tabelas.precos.filter(p => p.tabela_id === id), t.find(x => x.vigente).id);
    confere(ps.length === 5 && ps.every(p => p.empresa_id === K) && ps.find(p => p.cod === "X1603010").preco_fcl === 1234.5 && ps.find(p => p.cod === "160301").ncm === "39181000", "preços gravados (texto 1.234,50, código numérico, NCM só dígitos)");
    await menuItem(s.pg, '[data-modo-menu=\"lista\"]');
    await s.pg.fill("#lpBusca", "160301"); await s.pg.waitForTimeout(150);
    confere((await s.pg.textContent("#lpLista tbody tr .lp-preco")).startsWith("10,50"), "Lista de preço já mostra o preço novo depois de recarregar");
    confere((await tabelasDe(s.pg, B)).length === 1, "tabela da outra empresa não mudou");
    confere(s.erros.length === 0, `sem erros na página ${s.erros.join(" | ")}`);
    await s.ctx.close();

    // 2) usuário de consulta não pode
    s = await entrar(nav, base, "leo@kapazi.com.br");
    await s.pg.click("#lpAtualizar");
    confere(s.alertas.some(a => /consulta/.test(a)) && !(await s.pg.isVisible("#dlgAtu")), "usuário de consulta recebe aviso e não abre");
    await s.ctx.close();

    // 3) falha no meio da gravação: a tabela antiga continua valendo
    s = await entrar(nav, base, "ana@kapazi.com.br", {falhar: {precos: 1}});
    await s.pg.click("#lpAtualizar");
    await s.pg.setInputFiles("#atuArq", arq);
    await s.pg.waitForSelector("#atuCorpo select");
    await s.pg.click("#atuOk"); await s.pg.waitForTimeout(800);
    t = await tabelasDe(s.pg, K);
    confere(s.alertas.some(a => /Não foi possível/.test(a)) && t.length === 1 && t[0].id === 1 && t[0].vigente, `falha avisa e mantém a tabela antiga (${JSON.stringify(t)})`);
    confere(await s.pg.evaluate(() => FAKE_DB.tabelas.precos.every(p => [1, 2].includes(p.tabela_id))), "não sobra preço da tabela que falhou");
    await s.ctx.close();

    // 4) planilha real em reais (ATACADO): acha o layout e avisa da mudança grande
    if(process.env.ATACADO){
      s = await entrar(nav, base, "ana@kapazi.com.br");
      await s.pg.click("#lpAtualizar");
      await s.pg.setInputFiles("#atuArq", process.env.ATACADO);
      await s.pg.waitForSelector("#atuCorpo select", {timeout: 20000});
      const c = await s.pg.$$eval("#atuCorpo select", ss => ss.map(x => x.options[x.selectedIndex].text));
      r = await resumo(s.pg);
      console.log("      ATACADO:", c.join(" | "), JSON.stringify(r));
      confere(/CODIGO/.test(c[1]) && /PREÇO TABELA/.test(c[4]), "ATACADO: acha CODIGO e PREÇO TABELA");
      confere(r["Produtos na planilha"] > 500, "ATACADO: lê os produtos e ignora as linhas de grupo");
      confere((await s.pg.textContent("#atuCorpo")).includes("Atenção"), "ATACADO (reais): mostra aviso de mudança grande");
      await s.ctx.close();
    }
  } finally { await nav.close(); srv.close(); }
  console.log(falhas.length ? `\n${falhas.length} falha(s)` : "\nTudo certo");
  process.exit(falhas.length ? 1 : 0);
})();
