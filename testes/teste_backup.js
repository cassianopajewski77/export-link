// Teste do botão "Baixar backup" com o Supabase falso (testes/fake-supabase.js), sem internet.
// Uso: LIBS=<pasta node_modules com exceljs e jszip> node testes/teste_backup.js
// Monta duas empresas (Kapazi com arquivos antigos na raiz do bucket e uma segunda na pasta <id>/),
// baixa o backup de cada uma e confere que o .zip tem os documentos e arquivos dela e nada da outra.
const {chromium} = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const LIBS = process.env.LIBS, JSZip = require(path.join(LIBS, "jszip"));
const WEB = path.join(__dirname, "..", "web");
// abre o menu do topo que tem o item e clica no item
const menuItem = async (pg, sel) => { await pg.click(`header.top .menu:has(${sel}) > .menu-bt`); await pg.click(`header.top ${sel}`); };
const falhas = []; const confere = (cond, msg) => { console.log((cond ? "OK   " : "FALHA") + " " + msg); if(!cond) falhas.push(msg); };

const K = "4b415a49-0000-4000-8000-000000000001", B = "b0b0b0b0-0000-4000-8000-000000000002";
const SEGURO = /[A-Za-z0-9_\/!\-.*'() &$@;:+,]/;
const cod = rel => Array.from(rel).map(ch => SEGURO.test(ch) ? ch : "=" + ch.codePointAt(0).toString(16) + ";").join("");
const arq = (txt, type) => ({b64: Buffer.from(txt).toString("base64"), type, size: Buffer.byteLength(txt)});
const doc = (emp, tipo, numero, dados) => ({empresa_id: emp, tipo, numero, status: "emitido", dados});
const semente = {
  tabelas: {
    empresas: [
      {id: K, nome: "Kapazi", razao_social: "Kapazi Ind.", slug: "kapazi", prefixo: "KZ", contas: [], padroes: {}, storage_legado: true},
      {id: B, nome: "Exportadora Teste", razao_social: "Exportadora Teste", slug: "teste", prefixo: "ET", contas: [], padroes: {}, storage_legado: false}],
    membros: [{email: "ana@kapazi.com.br", empresa_id: K, papel: "consulta", ativo: true}, {email: "bia@teste.com", empresa_id: B, papel: "admin", ativo: true}],
    plataforma_admins: [],
    clientes: [{empresa_id: K, cod: "NV0001", nome: "Cliente Ñandú", origem: "base", ativo: true}, {empresa_id: B, cod: "B0001", nome: "Cliente B", origem: "cadastrado", ativo: true}],
    produtos: [], tabelas_preco: [], precos: [], embalagens: [],
    documentos: [
      doc(K, "proforma", "KZSS-001/26", {pf: {numero: "KZSS-001/26"}, cliente: {cod: "NV0001"}}),
      doc(K, "invoice", "KZSS-001/26", {numero: "KZSS-001/26", itens: []}),
      doc(K, "packing", "KZSS-001/26", {numero: "KZSS-001/26"}),
      doc(B, "proforma", "ET-001/26", {pf: {numero: "ET-001/26"}})],
    arquivos: []
  },
  storage: {arquivos: {
    [cod("Clientes/NV0001 - Cliente Ñandú/KZSS-001–26/Proforma KZSS-001.pdf")]: arq("%PDF-kapazi", "application/pdf"),
    [cod("Clientes/NV0001 - Cliente Ñandú/KZSS-001–26/dados_proforma.json")]: arq('{"pf":{}}', "application/json"),
    [cod("Clientes/NV0001 - Cliente Ñandú/.emptyFolderPlaceholder")]: arq("", "text/plain"),
    [cod("planilhas/base_fotos.xlsx")]: arq("xlsx-kapazi", "application/octet-stream"),
    [B + "/" + cod("Clientes/B0001 - Cliente B/ET-001/Proforma ET.pdf")]: arq("%PDF-b", "application/pdf")
  }}
};

const srv = http.createServer((req, res) => {
  const p = path.join(WEB, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if(!p.startsWith(WEB) || !fs.existsSync(p) || fs.statSync(p).isDirectory()){ res.writeHead(404); return res.end("404"); }
  res.writeHead(200, {"Content-Type": p.endsWith(".html") ? "text/html; charset=utf-8" : p.endsWith(".js") ? "application/javascript" : p.endsWith(".css") ? "text/css" : "application/octet-stream"});
  fs.createReadStream(p).pipe(res);
}).listen(0);

async function entrarEBaixar(nav, base, email){
  const ctx = await nav.newContext({acceptDownloads: true});
  await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  await ctx.route(/cdn\.jsdelivr\.net\/npm\/@supabase/, r => r.fulfill({contentType: "application/javascript", body: fs.readFileSync(path.join(__dirname, "fake-supabase.js"))}));
  await ctx.route(/cdnjs\.cloudflare\.com\/.*exceljs/, r => r.fulfill({contentType: "application/javascript", body: fs.readFileSync(path.join(LIBS, "exceljs/dist/exceljs.min.js"))}));
  await ctx.route(/cdnjs\.cloudflare\.com\/.*jszip/, r => r.fulfill({contentType: "application/javascript", body: fs.readFileSync(path.join(LIBS, "jszip/dist/jszip.min.js"))}));
  await ctx.addInitScript(s => { window.FAKE_DB = {tabelas: s.tabelas, storage: s.storage, chamadas: []}; }, semente);
  const pg = await ctx.newPage();
  const erros = []; pg.on("pageerror", e => erros.push(e.message)); pg.on("dialog", d => d.accept());
  pg.on("console", m => { if(process.env.DEBUG) console.log("  [console]", m.text()); });
  await pg.goto(base + "/index.html");
  await pg.evaluate(e => { localStorage.setItem("fake_sess", JSON.stringify({user: {email: e}})); localStorage.setItem("el_ultima_atividade", String(Date.now())); }, email);   // já entrou
  await pg.goto(base + "/gerador.html");
  await pg.waitForFunction(() => document.querySelector(".ponte-user"), null, {timeout: 20000});
  confere(!!(await pg.$('header.top [data-p="bkp"]')), `${email}: botão "Baixar backup" aparece`);
  const [dl] = await Promise.all([pg.waitForEvent("download", {timeout: 20000}), menuItem(pg, '[data-p="bkp"]')]);
  const zip = await JSZip.loadAsync(fs.readFileSync(await dl.path()));
  const info = await pg.evaluate(() => PONTE.ultimoBackup);
  confere(erros.length === 0, `${email}: sem erros na página ${erros.join(" | ")}`);
  await ctx.close();
  return {nome: dl.suggestedFilename(), zip, info, lista: Object.keys(zip.files).filter(n => !zip.files[n].dir).sort()};
}

(async () => {
  const base = `http://localhost:${srv.address().port}`;
  const nav = await chromium.launch();
  try{
    const k = await entrarEBaixar(nav, base, "ana@kapazi.com.br");
    console.log("     ", k.nome); k.lista.forEach(n => console.log("       " + n));
    confere(/^Backup Export Docs - Kapazi - \d{4}-\d\d-\d\d\.zip$/.test(k.nome), "nome do arquivo com empresa e data");
    confere(k.lista.includes("documentos/proforma/KZSS-001-26.json") && k.lista.includes("documentos/invoice/KZSS-001-26.json") && k.lista.includes("documentos/packing/KZSS-001-26.json"), "um .json por documento (proforma, invoice, packing)");
    confere(JSON.parse(await k.zip.file("documentos/proforma/KZSS-001-26.json").async("string")).pf.numero === "KZSS-001/26", "conteúdo do documento é o dados_proforma");
    confere(await k.zip.file("arquivos/Clientes/NV0001 - Cliente Ñandú/KZSS-001–26/Proforma KZSS-001.pdf").async("string") === "%PDF-kapazi", "PDF da pasta do cliente com nome acentuado volta igual");
    confere(k.lista.includes("arquivos/planilhas/base_fotos.xlsx"), "planilhas entram");
    confere(!k.lista.some(n => n.includes("emptyFolderPlaceholder")), "marcador de pasta vazia não entra");
    const kDocs = JSON.parse(await k.zip.file("banco/documentos.json").async("string")), kCli = JSON.parse(await k.zip.file("banco/clientes.json").async("string"));
    confere(kDocs.length === 3 && kDocs.every(d => d.empresa_id === "4b415a49-0000-4000-8000-000000000001") && kCli.length === 1, "banco/ só com linhas da Kapazi");
    confere(!k.lista.some(n => /ET-001|Cliente B/.test(n)), "nada da outra empresa no backup da Kapazi");
    confere(/Documentos:\r\n  invoice: 1\r\n  packing: 1\r\n  proforma: 1/.test(await k.zip.file("LEIA-ME.txt").async("string")), "LEIA-ME com o resumo");
    confere(k.info.erros.length === 0 && k.info.arquivos === 3, "3 arquivos, sem erros");

    const b = await entrarEBaixar(nav, base, "bia@teste.com");
    console.log("     ", b.nome); b.lista.forEach(n => console.log("       " + n));
    confere(b.lista.includes("documentos/proforma/ET-001-26.json") && b.lista.includes("arquivos/Clientes/B0001 - Cliente B/ET-001/Proforma ET.pdf"), "segunda empresa: documento e arquivo dela (sem a pasta <id>/ no caminho)");
    confere(!b.lista.some(n => /KZSS|Ñandú|base_fotos/.test(n)), "nada da Kapazi no backup da segunda empresa");
  }catch(e){ console.error(e); falhas.push(String(e)); }
  await nav.close(); srv.close();
  console.log(falhas.length ? `\n${falhas.length} falha(s)` : "\nTudo certo");
  process.exit(falhas.length ? 1 : 0);
})();
