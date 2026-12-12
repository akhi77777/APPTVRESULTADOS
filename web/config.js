/*
 * CAMATTI LOTERIAS — CONFIGURAÇÃO DO PAINEL
 * ------------------------------------------------------------------
 * A "máscara" agora é desenhada pelo próprio app, sobre uma grade:
 * todos os cards, barras e espaçamentos ficam alinhados automaticamente
 * e nítidos em qualquer resolução (HD, Full HD, 4K).
 *
 * Para mudar a ordem/posição dos cards, mexa em "colunas".
 * Para mudar o que aparece dentro de um card, mexa em "linhas".
 *
 * Tipos de linha:
 *   concurso|data -> barra dupla: "CONCURSO 2473" e a data do sorteio
 *   proximo       -> data do próximo sorteio
 *   dezenas       -> bolinhas das dezenas (1º sorteio)
 *   dezenas2      -> bolinhas do 2º sorteio (Dupla Sena)
 *   grade         -> dezenas em grade (Lotofácil / Lotomania)
 *   trevos        -> trevos da +Milionária
 *   status        -> "ACUMULOU!" ou "2 GANHADORES!" (faixa principal)
 *   status2       -> idem, 2º sorteio da Dupla Sena
 *   faixaN        -> linha de premiação N (0 = primeira faixa)
 *   time / mes    -> Time do Coração / Mês da Sorte
 *   bilheteN, premioN -> Federal (N = 0..4)
 *   estimativa    -> estimativa do próximo concurso
 *   rotulo:XYZ    -> título "XYZ" sem barra (ex.: "2º SORTEIO")
 *   texto:XYZ     -> barra com texto fixo "XYZ"
 *   flex          -> espaço que estica (empurra o resto para baixo)
 */
window.PAINEL_CONFIG = {

  // Personalização PADRÃO. Cada lotérica muda isso na própria TV:
  // segure o botão OK do controle por 2 segundos (ou aperte MENU) para abrir as Configurações.
  cliente: {
    nome: 'SUA LOTÉRICA',       // use | para quebrar em 2 linhas: 'SUA|LOTÉRICA'
    subtitulo: '',              // linha pequena opcional (ex.: telefone)
    logoCaixa: true,            // mostra o logo "loterias CAIXA" embaixo do nome
    fonte: 'CAIXA Std',         // fonte da tabela (a oficial das Loterias CAIXA ou qualquer fonte do Google Fonts)
    fonteTitulos: 'CAIXA Std',  // fonte dos títulos dos cards
    fonteNome: 'CAIXA Std'      // fonte do nome no centro
  },

  // Fontes que aparecem para escolher nas Configurações da TV.
  // As três primeiras são as fontes oficiais da Caixa, baixadas do próprio site da Caixa:
  // CAIXA Std (a das Loterias) e Caixa Display / Caixa Text (marca nova da Caixa). As outras são do Google Fonts.
  fontesDisponiveis: ['CAIXA Std', 'Caixa Display', 'Caixa Text', 'Roboto Condensed', 'Roboto', 'Oswald', 'Barlow Condensed', 'Bebas Neue', 'Anton',
    'Montserrat', 'Poppins', 'Archivo Narrow', 'Fira Sans Condensed', 'Saira Condensed', 'Rajdhani', 'Teko',
    'Exo 2', 'Ubuntu Condensed', 'Open Sans', 'Lato', 'Nunito', 'Raleway', 'Russo One', 'Kanit',
    'Titillium Web', 'Alfa Slab One', 'Righteous'],

  // Fontes de dados, na ordem de preferência. O app consulta todas e
  // usa a que tiver o concurso MAIS RECENTE (se empatar, vale a primeira).
  // {id} = loteria, {n} = número do concurso (usado quando um resultado está atrasado)
  fontes: [
    { nome: 'Caixa', tipo: 'caixa', url: 'https://servicebus2.caixa.gov.br/portaldeloterias/api/{id}',
      urlConcurso: 'https://servicebus2.caixa.gov.br/portaldeloterias/api/{id}/{n}' },
    { nome: 'API pública', tipo: 'guidi', url: 'https://loteriascaixa-api.herokuapp.com/api/{id}/latest',
      urlConcurso: 'https://loteriascaixa-api.herokuapp.com/api/{id}/{n}' }
  ],

  // Resultado atrasado: se o sorteio já passou e o concurso novo não apareceu,
  // o app procura o concurso pelo número em todas as fontes a cada 3 min e
  // mostra "AGUARDANDO RESULTADO" no card. Horário típico dos sorteios:
  horarioSorteio: { domingo: '11:00', semana: '21:00' },
  atrasoMin: 60,        // minutos após o sorteio para considerar "atrasado"
  atrasoMaxHoras: 72,   // depois disso, volta ao ritmo normal (ex.: sorteio adiado)

  // Frequência de atualização dos resultados (minutos)
  intervaloNormalMin: 15,
  intervaloPicoMin: 3,
  // Horários em que os resultados costumam sair (busca a cada 3 min).
  // Desde 19/07/2026 a Caixa não sorteia mais aos sábados: os sorteios de
  // fim de semana são no DOMINGO às 11h; de segunda a sexta, a partir das 20h/21h.
  // dias: 0 = domingo, 1 = segunda ... 6 = sábado (vazio = todos os dias)
  pico: [
    { dias: [1, 2, 3, 4, 5], inicio: '19:45', fim: '23:59' },
    { dias: [0], inicio: '10:45', fim: '13:30' },
    { dias: [0, 6], inicio: '19:45', fim: '23:59' }  // sorteios especiais/antecipados
  ],

  // Recarrega o painel uma vez por dia (limpa a memória da TV)
  recarregarDiariamenteAs: '05:00',

  // Rodapé "Atualizado às..."
  mostrarRodape: false,

  // Proteção contra marcas na tela (burn-in)
  protecaoTela: {
    deslocamentoPx: 3,      // move o painel inteiro até 3 px...
    intervaloMin: 4,        // ...a cada 4 minutos (imperceptível)
    // Tela preta fora do expediente (os resultados continuam atualizando). A lotérica também escolhe isso nas Configurações da TV.
    // Para ativar, troque null por algo como { de: '20:00', ate: '07:30' }
    telaPretaHorario: null
  },

  // Grade da tela (pixels de referência; a tela é 1366 x 768 e o app
  // amplia por igual para o tamanho real da TV)
  grade: { margem: 25, espaco: 14, topo: 22, base: 22 },

  // Cada coluna lista os cards de cima para baixo.
  // O último card de cada coluna estica até o rodapé.
  colunas: [
    ['megasena', 'federal'],
    ['timemania', 'lotomania'],
    ['supersete', 'LOGO', 'lotofacil'],
    ['duplasena', 'quina'],
    ['diadesorte', 'maismilionaria']
  ],

  loterias: {
    megasena: {
      nome: 'mega-sena', cabecalho: '#07af6a', corpo: '#009e86', bola: '#209869', texto: '#0b5e49',
      rotulos: ['SENA', 'QUINA', 'QUADRA'],
      linhas: ['concurso|data', 'proximo', 'dezenas', 'status', 'faixa0', 'faixa1', 'faixa2', 'flex', 'estimativa']
    },
    timemania: {
      nome: 'timemania', cabecalho: '#fff300', corpo: '#dbd663', tituloCor: '#02a653', bola: '#00a83a', texto: '#2f6b00', brilho: '#00c853',
      rotulos: ['7 ACERTOS', '6 ACERTOS', '5 ACERTOS', '4 ACERTOS', '3 ACERTOS', 'TIME CORAÇÃO'],
      linhas: ['concurso|data', 'proximo', 'dezenas', 'status', 'time', 'faixa0', 'faixa1', 'faixa2',
               'faixa3', 'faixa4', 'faixa5', 'flex', 'estimativa']
    },
    supersete: {
      nome: 'super sete', cabecalho: '#c2d929', corpo: '#aac85a', bola: '#7fae1c', texto: '#4b6b0c', brilho: '#ffffff',
      rotulos: ['7 ACERTOS', '6 ACERTOS', '5 ACERTOS', '4 ACERTOS', '3 ACERTOS'],
      linhas: ['concurso|data', 'proximo', 'dezenas', 'status', 'faixa0', 'faixa1', 'faixa2', 'faixa3',
               'faixa4', 'flex', 'estimativa']
    },
    duplasena: {
      nome: 'dupla sena', cabecalho: '#a33c4d', corpo: '#945b60', bola: '#a61324', texto: '#7a1f2c',
      rotulos: ['SENA', 'QUINA', 'QUADRA', 'TERNO', 'SENA', 'QUINA', 'QUADRA', 'TERNO'],
      linhas: ['concurso|data', 'proximo', 'rotulo:1º SORTEIO', 'dezenas', 'status', 'faixa0', 'faixa1', 'faixa2', 'faixa3',
               'rotulo:2º SORTEIO', 'dezenas2', 'status2', 'faixa4', 'faixa5', 'faixa6', 'faixa7',
               'flex', 'estimativa']
    },
    diadesorte: {
      nome: 'dia de sorte', cabecalho: '#f0cb3c', corpo: '#c6c16e', bola: '#cb852b', texto: '#7d6a12', brilho: '#ff4d1a',
      rotulos: ['7 ACERTOS', '6 ACERTOS', '5 ACERTOS', '4 ACERTOS', 'MÊS DA SORTE'],
      linhas: ['concurso|data', 'proximo', 'dezenas', 'status', 'faixa0', 'faixa1', 'faixa2', 'faixa3',
               'mes', 'faixa4', 'flex', 'estimativa']
    },
    federal: {
      nome: 'federal', cabecalho: '#005ea8', corpo: '#007fe4', bola: '#103099', texto: '#0a4f9c',
      rotulos: ['1º PRÊMIO', '2º PRÊMIO', '3º PRÊMIO', '4º PRÊMIO', '5º PRÊMIO'],
      linhas: ['concurso|data', 'flex',
               'bilhete0', 'premio0', 'flex', 'bilhete1', 'premio1', 'flex', 'bilhete2', 'premio2', 'flex',
               'bilhete3', 'premio3', 'flex', 'bilhete4', 'premio4']
    },
    // Loteca: aparece no lugar da Federal quando a lotérica escolhe "Quadro da Federal: Loteca" nas Configurações da TV
    loteca: {
      nome: 'loteca', cabecalho: '#d1202a', corpo: '#e5484d', bola: '#b3141c', texto: '#9c1219',
      somenteFontes: ['caixa'],   // a API pública reserva não tem a Loteca
      rotulos: ['14 ACERTOS', '13 ACERTOS'],
      linhas: ['concurso|data', 'proximo',
               'jogo0', 'jogo1', 'jogo2', 'jogo3', 'jogo4', 'jogo5', 'jogo6',
               'jogo7', 'jogo8', 'jogo9', 'jogo10', 'jogo11', 'jogo12', 'jogo13',
               'status', 'faixa0', 'faixa1', 'flex', 'estimativa']
    },
    lotomania: {
      nome: 'lotomania', cabecalho: '#f9951b', corpo: '#d9964f', bola: '#f78100', texto: '#9a5a12', brilho: '#ffffff', colunas: 5,
      rotulos: ['20 ACERTOS', '19 ACERTOS', '18 ACERTOS', '17 ACERTOS', '16 ACERTOS', '15 ACERTOS', '0 ACERTOS'],
      linhas: ['concurso|data', 'proximo', 'grade', 'status', 'faixa0', 'faixa1', 'faixa2', 'faixa3', 'faixa4',
               'faixa5', 'faixa6', 'flex', 'estimativa']
    },
    lotofacil: {
      nome: 'lotofácil', cabecalho: '#94258e', corpo: '#854d9b', bola: '#930089', texto: '#5e2a72', colunas: 5,
      rotulos: ['15 ACERTOS', '14 ACERTOS', '13 ACERTOS', '12 ACERTOS', '11 ACERTOS'],
      linhas: ['concurso|data', 'proximo', 'grade', 'status', 'faixa0', 'faixa1', 'faixa2', 'faixa3', 'faixa4',
               'flex', 'estimativa']
    },
    quina: {
      nome: 'quina', cabecalho: '#005ea8', corpo: '#016ba7', bola: '#260085', texto: '#01507f',
      rotulos: ['QUINA', 'QUADRA', 'TERNO', 'DUQUE'],
      linhas: ['concurso|data', 'proximo', 'dezenas', 'status', 'faixa0', 'faixa1', 'faixa2', 'faixa3', 'flex', 'estimativa']
    },
    maismilionaria: {
      nome: '+milionária', cabecalho: '#303586', corpo: '#2e418b', bola: '#2e3192', trevo: '#00a651', texto: '#2e3a7a',
      rotulos: ['6 + 2 TREVOS', '6 + 1/0 TREVO', '5 + 2 TREVOS', '5 + 1/0 TREVO', '4 + 2 TREVOS',
                '4 + 1/0 TREVO', '3 + 2 TREVOS', '3 + 1 TREVO', '2 + 2 TREVOS', '2 + 1 TREVO'],
      linhas: ['concurso|data', 'proximo', 'dezenas', 'trevos', 'status', 'faixa0', 'faixa1', 'faixa2', 'faixa3',
               'faixa4', 'faixa5', 'faixa6', 'faixa7', 'faixa8', 'faixa9', 'flex', 'estimativa']
    }
  }
};
