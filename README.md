# Integração PNCP ➡️ Pipefy (Licitações RJ)

Este é um script de automação construído em Node.js que realiza a raspagem (web scraping) de dados de licitações públicas do estado do Rio de Janeiro no Portal Nacional de Contratações Públicas (PNCP) e as cadastra automaticamente em tabelas (databases/pipes) do Pipefy.

O bot filtra automaticamente por licitações voltadas a **serviços** (manutenção, prestação de serviços, etc.) ativas nos últimos 30 dias.

## 🚀 Funcionalidades

* **Busca Automatizada:** Consulta as modalidades Pregão Eletrônico (6) e Dispensa (8) no estado do RJ.
* **Filtro de Palavras-chave:** Separa apenas os editais que contêm palavras como "serviço", "manutenção", entre outras, no objeto ou título.
* **Anti-Bloqueio (Stealth):** Utiliza `puppeteer-extra-plugin-stealth` para evitar bloqueios de firewalls (como o F5 BIG-IP) do governo.
* **Sistema de Retry:** Tenta buscar as páginas até 3 vezes em caso de falha na requisição.
* **Prevenção de Duplicidade:** Checa se o edital já existe no Pipefy antes de criar um novo registro.
* **Criação Dinâmica de Órgãos:** Cadastra o órgão contratante automaticamente caso ele ainda não exista na base.

## 📋 Pré-requisitos

Antes de começar, você precisará ter instalado em sua máquina:
* [Node.js](https://nodejs.org/) (versão 16 ou superior recomendada)
* Conta ativa e permissões no [Pipefy](https://www.pipefy.com/) para criar registros nas tabelas alvo.

## 🔧 Instalação e Configuração

1. **Clone o repositório:**
   ```bash
   git clone [https://github.com/seu-usuario/seu-repositorio.git](https://github.com/seu-usuario/seu-repositorio.git)
   cd seu-repositorio
