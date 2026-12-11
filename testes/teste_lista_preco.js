// Teste da aba "Lista de preço" com o Supabase falso (testes/fake-supabase.js), sem internet.
// Uso: node testes/teste_lista_preco.js   (SHOT=arquivo.png salva um print da aba)
// Duas empresas com tabelas de preço diferentes: cada usuário só vê os preços da sua empresa;
// busca por código e por nome (sem acento), código exato primeiro, botão Copiar.
const {chromium} = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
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
    membros: [{email: "ana@kapazi.com.br", empresa_id: K, papel: "consulta", ativo: true}, {email: "bia@teste.com", empresa_id: B, papel: "admin", ativo: true}],
    plataforma_admins: [], clientes: [], produtos: [], embalagens: [{empresa_id: K, cod: "160301", tipo: "CAIXA", por_embalagem: 10}], documentos: [], arquivos: [],
    tabelas_preco: [{id: 1, empresa_id: K, nome: "TABELA 2026", vigente: true, importado_em: "2026-10-21T17:17:09Z"}, {id: 2, empresa_id: B, nome: "TABELA B", vigente: true, importado_em: "2026-11-01T10:00:00Z"}],
    precos: [
      preco(K, 1, 1, "160301", "ACQUA KAP 30CM X 30CM CINZA KIT C/6PCS", "KT", 9.8765),
      preco(K, 1, 2, "160303", "ACQUA KAP 30CM X 30CM PRETO KIT C/6PCS", "KT", 9.8765),
      preco(K, 1, 3, "AFDG0101", "TAPETE ANTIFADIGA INDUSTRIAL 0,90M X 0,60M", "PC", 22.5),
      preco(K, 1, 4, "X1603010", "CAPACHO COMPOSIÇÃO 160301 VINIL", "M2", 1234.5),
      preco(B, 2, 1, "SEGREDO1", "PRODUTO SÓ DA EMPRESA B", "UN", 777)]
  },
  storage: {arquivos: {}}
};

const srv = http.createServer((req, res) => {
  const p = path.join(WEB, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if(!p.startsWith(WEB) || !fs.existsSync(p) || fs.statSync(p).isDirectory()){ res.writeHead(404); return res.end("404"); }
  res.writeHead(200, {"Content-Type": p.endsWith(".html") ? "text/html; charset=utf-8" : p.endsWith(".js") ? "application/javascript" : p.endsWith(".css") ? "text/css" : "application/octet-stream"});
  fs.createReadStream(p).pipe(res);
}).listen(0);

async function entrar(nav, base, email){
  const ctx = await nav.newContext({viewport: {width: 1366, height: 800}});
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], {origin: base});
  await ctx.route(/^https?:\/\/(?!localhost)/, r => r.abort());
  await ctx.route(/cdn\.jsdelivr\.net\/npm\/@supabase/, r => r.fulfill({contentType: "application/javascript", body: fs.readFileSync(path.join(__dirname, "fake-supabase.js"))}));
  await ctx.addInitScript(s => { window.FAKE_DB = {tabelas: s.tabelas, storage: s.storage, chamadas: []}; }, semente);
  const pg = await ctx.newPage();
  const erros = []; pg.on("pageerror", e => erros.push(e.message)); pg.on("dialog", d => d.accept());
  await pg.goto(base + "/index.html");
  await pg.evaluate(e => { localStorage.setItem("fake_sess", JSON.stringify({user: {email: e}})); localStorage.setItem("el_ultima_atividade", String(Date.now())); }, email);
  await pg.goto(base + "/gerador.html");
  await pg.waitForFunction(() => document.querySelector(".ponte-user"), null, {timeout: 20000});
  await menuItem(pg, '[data-modo-menu=\"lista\"]');
  return {ctx, pg, erros};
}
const linhas = pg => pg.$$eval("#lpLista tbody tr", trs => trs.map(tr => ({cod: tr.querySelector(".lp-cod").textContent, preco: tr.querySelector(".lp-preco").textContent.trim(), sub: (tr.querySelector(".lp-sub") || {}).textContent || ""})));
async function buscar(pg, t){ await pg.fill("#lpBusca", t); await pg.waitForTimeout(150); return linhas(pg); }

(async () => {
  const base = `http://localhost:${srv.address().port}`;
  const nav = await chromium.launch();
  try{
    const {ctx, pg, erros} = await entrar(nav, base, "ana@kapazi.com.br");
    confere(await pg.isVisible("#listaMain") && !(await pg.isVisible("#pfMain")), "aba Lista de preço abre e esconde a proforma");
    confere(await pg.evaluate(() => document.activeElement.id) === "lpBusca", "campo de busca já vem com o cursor");
    let l = await linhas(pg);
    confere(l.length === 4, `lista completa mostra os 4 produtos da Kapazi (${l.length})`);
    confere(!l.some(x => x.cod === "SEGREDO1"), "não mostra produto de outra empresa");
    l = await buscar(pg, "160301");
    confere(l.length === 2 && l[0].cod === "160301", `código exato vem primeiro (${l.map(x => x.cod)})`);
    confere(l[0].preco.startsWith("9,8765") && /\/ KT/.test(l[0].preco), `preço com 4 casas e unidade (${l[0].preco})`);
    confere(/10 por caixa/.test(l[0].sub), `mostra embalagem (${l[0].sub})`);
    l = await buscar(pg, "acqua preto");
    confere(l.length === 1 && l[0].cod === "160303", "busca por palavras do nome");
    l = await buscar(pg, "composicao");
    confere(l.length === 1 && l[0].cod === "X1603010" && l[0].preco.startsWith("1.234,50"), `nome sem acento acha COMPOSIÇÃO (${JSON.stringify(l)})`);
    l = await buscar(pg, "afdg");
    confere(l.length === 1, "código em minúsculas");
    await pg.click("#lpLista tbody tr button");
    confere(await pg.evaluate(() => navigator.clipboard.readText()) === "AFDG0101 - TAPETE ANTIFADIGA INDUSTRIAL 0,90M X 0,60M: USD 22,50 / PC", "Copiar põe código, descrição e preço na área de transferência");
    l = await buscar(pg, "zzz nada");
    confere(l.length === 0 && /Nenhum produto/.test(await pg.textContent("#lpLista")), "busca sem resultado avisa");
    await pg.press("#lpBusca", "Escape");
    confere((await linhas(pg)).length === 4, "Esc limpa a busca");
    if(process.env.SHOT){ await buscar(pg, "acqua"); await pg.screenshot({path: process.env.SHOT}); }
    await pg.click('nav.modos [data-modo="pf"]');
    confere(await pg.isVisible("#pfMain") && !(await pg.isVisible("#listaMain")), "volta para a proforma");
    confere(erros.length === 0, `sem erros na página ${erros.join(" | ")}`);
    await ctx.close();

    const b = await entrar(nav, base, "bia@teste.com");
    l = await linhas(b.pg);
    confere(l.length === 1 && l[0].cod === "SEGREDO1", "outra empresa só vê a própria tabela");
    await b.ctx.close();
  } finally { await nav.close(); srv.close(); }
  console.log(falhas.length ? `\n${falhas.length} falha(s)` : "\nTudo certo");
  process.exit(falhas.length ? 1 : 0);
})();
