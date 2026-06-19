const puppeteer = require("puppeteer-extra");
const StealthPlugin = require("puppeteer-extra-plugin-stealth");
puppeteer.use(StealthPlugin());

// ==========================================
// CONFIGURAÇÕES GERAIS
// ==========================================
const PIPEFY_API_URL = "https://api.pipefy.com/graphql";
const PIPEFY_TOKEN = "eyJhbGciOiJIUzUxMiJ9.eyJpc3MiOiJQaXBlZnkiLCJpYXQiOjE3Nzk4MDQ5MzMsImp0aSI6IjhhYjFhYTJhLTMyNmUtNGI5OS1iMWE0LTlmMjRmOTc1NWExNSIsInN1YiI6MzA3MTY2OTgzLCJ1c2VyIjp7ImlkIjozMDcxNjY5ODMsImVtYWlsIjoibG1hY2hhZG9Ac2lzdGVtYXNsaWZlLmNvbS5iciJ9LCJ1c2VyX3R5cGUiOiJhdXRoZW50aWNhdGVkIn0.HyruEKXrYmXD7zUfLpCPBsWzU_YwxoAle5YL7v5DKnRaoq8DVpx0cqVBvhusG-2ZEZLfWmdWUDthIyEbRLm9kw"; // ⚠️ COLOQUE SEU TOKEN AQUI
const TABLE_ORGAOS_ID = "307169398"; // Mantido: Tabela de Órgãos (Database)
const PIPE_ID = "307207998"; // 🟢 NOVO: ID do seu Funil de Licitações (Pipe)

// Códigos das Modalidades (6 = Pregão Eletrônico, 8 = Dispensa)
const MODALIDADES_ALVO = [6];

// ==========================================
// FUNÇÕES AUXILIARES DE DATA
// ==========================================
function formatarDataPNCP(data) {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, "0");
  const dia = String(data.getDate()).padStart(2, "0");
  return `${ano}${mes}${dia}`;
}

// ==========================================
// FUNÇÃO 1: BUSCAR DADOS (PUPPETEER SUPER-RÁPIDO)
// ==========================================
async function fetchLicitacoesRJ() {
  let licitacoesFiltradas = [];

  const dataFinalObj = new Date();
  const dataInicialObj = new Date();
  dataInicialObj.setDate(dataInicialObj.getDate() - 30);

  const dataInicial = formatarDataPNCP(dataInicialObj);
  const dataFinal = formatarDataPNCP(dataFinalObj);
  const hoje = new Date();

  console.log("Iniciando modo Stealth: Abrindo Chrome para burlar o F5 BIG-IP...");
  const browser = await puppeteer.launch({
    headless: false,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--start-maximized"],
  });

  const page = await browser.newPage();

  console.log(`[Busca] Procurando licitações publicadas entre ${dataInicial} e ${dataFinal}...`);

  for (const modalidade of MODALIDADES_ALVO) {
    let pagina = 1;
    let temMaisPaginas = true;

    while (temMaisPaginas) {
      console.log(`[Buscando] Modalidade ${modalidade} - Página ${pagina}...`);
      const urlBusca = `https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao?dataInicial=${dataInicial}&dataFinal=${dataFinal}&codigoModalidadeContratacao=${modalidade}&uf=RJ&pagina=${pagina}`;

      let sucessoBusca = false;
      let tentativas = 0;
      let jsonList;

      while (!sucessoBusca && tentativas < 3) {
        try {
          await page.goto(urlBusca, { waitUntil: "domcontentloaded", timeout: 60000 });
          const jsonText = await page.evaluate(() => document.body.innerText);
          jsonList = JSON.parse(jsonText);
          sucessoBusca = true;
        } catch (e) {
          tentativas++;
          console.log(`⚠️ Falha ao carregar Página ${pagina}. Tentativa ${tentativas}/3...`);
          if (tentativas === 3) break;
          await new Promise((resolve) => setTimeout(resolve, 2000));
        }
      }

      if (!sucessoBusca) break;

      let editais = Array.isArray(jsonList) ? jsonList : jsonList.data || [];

      if (editais.length === 0) {
        temMaisPaginas = false;
        break;
      }

      for (const edital of editais) {
        const encerramento = new Date(edital.dataEncerramentoProposta || edital.dataAberturaProposta);
        if (encerramento < hoje) continue;

        const cnpjCorreto = edital.orgaoEntidade?.cnpj || edital.cnpjOrgao;
        if (!cnpjCorreto) continue;

        const objetoDaCompra = (edital.objetoCompra || "").toLowerCase();
        const tituloDaCompra = (edital.siorgResumido || "").toLowerCase(); 

        const isServico =
          objetoDaCompra.includes("serviço") ||
          objetoDaCompra.includes("servico") ||
          objetoDaCompra.includes("manutenção") ||
          objetoDaCompra.includes("manutencao") ||
          objetoDaCompra.includes("prestação") ||
          objetoDaCompra.includes("prestacao") ||
          tituloDaCompra.includes("serviço") ||
          tituloDaCompra.includes("servico");

        if (isServico) {
          licitacoesFiltradas.push({
            id: `${cnpjCorreto}-${edital.anoCompra}-${edital.numeroCompra}`,
            description: edital.objetoCompra || "Objeto não informado",
            orgao_cnpj: cnpjCorreto,
            orgao_nome: edital.orgaoEntidade?.razaoSocial || edital.nomeOrgao || "Órgão Desconhecido",
            data_fim_vigencia: edital.dataEncerramentoProposta || "",
            item_url: edital.linkSistemaOrigem || "",
          });

          console.log(`✔️ [ACHOU] Licitação de Serviço encontrada: ${cnpjCorreto} - ${edital.anoCompra}/${edital.numeroCompra}`);
        }
      }
      pagina++;
    }
  }

  console.log("Fechando o Chrome Stealth...");
  await browser.close();
  return licitacoesFiltradas;
}

// ==========================================
// FUNÇÃO 2: UPSERT DO ÓRGÃO (MANTIDO EM TABELA/DATABASE)
// ==========================================
async function getOrCreateOrgao(cnpj, nomeOrgao) {
  const nomeLimpo = nomeOrgao
    ? nomeOrgao.replace(/"/g, '\\"').replace(/\n/g, "\\n")
    : "Órgão não especificado";
  const searchQuery = `query { table_records(table_id: "${TABLE_ORGAOS_ID}", search: { title: "${cnpj}" }) { edges { node { id } } } }`;

  try {
    const searchResponse = await fetch(PIPEFY_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${PIPEFY_TOKEN}` },
      body: JSON.stringify({ query: searchQuery }),
    });
    const searchResult = await searchResponse.json();
    const records = searchResult.data?.table_records?.edges || [];
    if (records.length > 0) return records[0].node.id;

    const createQuery = `mutation { createTableRecord( input: { table_id: "${TABLE_ORGAOS_ID}" fields_attributes: [ { field_id: "cpnj", field_value: "${cnpj}" } { field_id: "nome_do_rg_o", field_value: "${nomeLimpo}" } ] } ) { table_record { id } } }`;
    const createResponse = await fetch(PIPEFY_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${PIPEFY_TOKEN}` },
      body: JSON.stringify({ query: createQuery }),
    });
    const createResult = await createResponse.json();
    return createResult.data?.createTableRecord?.table_record?.id || null;
  } catch (error) {
    return null;
  }
}

// ==========================================
// FUNÇÃO EXTRA: CHECAR DUPLICIDADE NO PIPE (CARDS)
// ==========================================
async function checkLicitacaoExists(idLicitacao) {
  const searchQuery = `query { cards(pipe_id: "${PIPE_ID}", search: { title: "${idLicitacao}" }) { edges { node { id } } } }`;
  try {
    const response = await fetch(PIPEFY_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${PIPEFY_TOKEN}` },
      body: JSON.stringify({ query: searchQuery }),
    });
    const result = await response.json();
    const cards = result.data?.cards?.edges || [];
    return cards.length > 0;
  } catch (error) {
    return false;
  }
}

// ==========================================
// FUNÇÃO 3: CRIAR O CARD NO PIPEFY
// ==========================================
async function createPipefyRecord(licitacao) {
  const idLicitacao = licitacao.id;
  const jaExiste = await checkLicitacaoExists(idLicitacao);
  if (jaExiste) {
    console.log(`[Licitação] Oportunidade ${idLicitacao} já está no seu funil. Pulando...`);
    return;
  }

  const description = licitacao.description;
  const cnpjOrgao = licitacao.orgao_cnpj;
  const nomeOrgao = licitacao.orgao_nome;
  const dataEncerramento = licitacao.data_fim_vigencia
    ? licitacao.data_fim_vigencia.split("T")[0]
    : "";
  const linkEdital = licitacao.item_url || "Link não disponibilizado";

  const objetoLimpo = description.replace(/"/g, '\\"').replace(/\n/g, "\\n");
  
  const orgaoDinamicoId = await getOrCreateOrgao(cnpjOrgao, nomeOrgao);

  if (!orgaoDinamicoId) return;

  // 🟢 AJUSTE FINO: Campo Connector formatado como Array de string "[\\"ID\\"]"
  const query = `mutation {
    createCard(
      input: {
        pipe_id: "${PIPE_ID}"
        fields_attributes: [
          { field_id: "id_licita_o", field_value: "${idLicitacao}" }
          { field_id: "objeto", field_value: "${objetoLimpo}" }
          { field_id: "rg_o_contratante", field_value: "${orgaoDinamicoId}" }
          { field_id: "link_edital", field_value: "${linkEdital}" }
          { field_id: "data_de_encerramento", field_value: "${dataEncerramento}" }
        ]
      }
    ) {
      card { id }
    }
  }`;

  try {
    const response = await fetch(PIPEFY_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${PIPEFY_TOKEN}` },
      body: JSON.stringify({ query }),
    });
    const result = await response.json();
    if (!result.errors) {
      console.log(`[Licitação] Card criado com sucesso! ID no Pipefy: ${result.data.createCard.card.id}`);
    } else {
      console.error(`[Licitação] Erro ao criar Card:`, JSON.stringify(result.errors));
    }
  } catch (error) {
    console.error("Erro na requisição para o Pipefy:", error);
  }
}

// ==========================================
// FUNÇÃO 4: ORQUESTRADOR PRINCIPAL
// ==========================================
async function syncPNCPtoPipefy() {
  console.log("Iniciando busca de editais no Rio de Janeiro...");
  const licitacoes = await fetchLicitacoesRJ();

  if (licitacoes.length === 0) {
    console.log("Nenhuma licitação de SERVIÇO válida do RJ encontrada nesta rodada.");
    return;
  }

  console.log(`\n========================================`);
  console.log(`Encontradas ${licitacoes.length} licitações de SERVIÇO prontas.`);
  console.log(`Iniciando injeção de Cards no Pipefy...`);
  console.log(`========================================\n`);

  for (const licitacao of licitacoes) {
    await createPipefyRecord(licitacao);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  console.log("\nSincronização finalizada!");
}

syncPNCPtoPipefy();