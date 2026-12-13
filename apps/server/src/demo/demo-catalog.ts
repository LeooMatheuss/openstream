/**
 * Catálogo da demonstração (ADR 0033): curtas publicados até 1930, em domínio público no Brasil
 * (Lei 9.610/98, art. 44: obras audiovisuais, 70 anos contados da publicação) e nos Estados Unidos
 * (obras publicadas antes de 1931). Cada item do Internet Archive traz a marca de domínio público ou
 * CC0 declarada por quem o enviou; a licença da demonstração registra essa fonte.
 *
 * A ordem é a da fila do worker: o maior arquivo (Viagem à Lua, ~560 MB) vai por último para não
 * segurar os curtos. Os metadados ficam aqui para a demonstração funcionar também sem internet: nesse caso só o vídeo
 * (clipe sintético) e as capas (servidas pelo próprio acervo) mudam. Sinopses escritas para o projeto.
 */
export interface DemoFilm {
  /** Identificador do item no Internet Archive. */
  identifier: string;
  originalTitle: string;
  year: number;
  runtimeMinutes: number | null;
  /** Licença declarada no item do acervo. */
  licenseUrl: string;
  language: 'fr' | 'en';
  pt: { title: string; overview: string };
  en: { title: string; overview: string };
}

export const DEMO_FILMS: readonly DemoFilm[] = [
  {
    identifier: 'TheGreatTrainRobbery1903_201307',
    originalTitle: 'The Great Train Robbery',
    year: 1903,
    runtimeMinutes: 12,
    licenseUrl: 'http://creativecommons.org/publicdomain/mark/1.0/',
    language: 'en',
    pt: {
      title: 'O Grande Roubo do Trem',
      overview:
        'Bandidos rendem o telegrafista, assaltam um trem e fogem a cavalo, perseguidos por um grupo armado. Um dos primeiros faroestes, com montagem paralela e o famoso tiro em direção à plateia.',
    },
    en: {
      title: 'The Great Train Robbery',
      overview:
        'Bandits overpower a telegraph operator, rob a train and flee on horseback with a posse in pursuit. One of the first westerns, with parallel editing and the famous shot fired at the audience.',
    },
  },
  {
    identifier: 'FELIXTHECATTRIFLESWITHTIME',
    originalTitle: 'Felix the Cat Trifles with Time',
    year: 1925,
    runtimeMinutes: null,
    licenseUrl: 'https://creativecommons.org/publicdomain/mark/1.0/',
    language: 'en',
    pt: {
      title: 'Gato Félix brinca com o tempo',
      overview:
        'Cansado da vida difícil, Félix convence o Pai Tempo a mandá-lo para a Idade da Pedra, onde descobre que o passado tem seus próprios problemas. Animação muda da Pat Sullivan Studios.',
    },
    en: {
      title: 'Felix the Cat Trifles with Time',
      overview:
        'Tired of hard times, Felix talks Father Time into sending him back to the Stone Age, where he learns the past has troubles of its own. A silent cartoon from Pat Sullivan Studios.',
    },
  },
  {
    identifier: 'FelixTheCat-CatInTheSwim1922',
    originalTitle: 'Felix the Cat in Cat in the Swim',
    year: 1922,
    runtimeMinutes: 4,
    licenseUrl: 'http://creativecommons.org/publicdomain/zero/1.0/',
    language: 'en',
    pt: {
      title: 'Gato Félix vai nadar',
      overview:
        'Um dia de praia vira uma sequência de confusões para o Gato Félix, que não perde a chance de improvisar com o próprio rabo. Curta de animação muda.',
    },
    en: {
      title: 'Felix the Cat in Cat in the Swim',
      overview:
        'A day at the beach turns into a string of mishaps for Felix, who never misses a chance to improvise with his own tail. A silent animated short.',
    },
  },
  {
    identifier: 'CC_1916_05_15_TheFloorwalker',
    originalTitle: 'The Floorwalker',
    year: 1916,
    runtimeMinutes: 19,
    licenseUrl: 'http://creativecommons.org/licenses/publicdomain/',
    language: 'en',
    pt: {
      title: 'O Chefe de Seção',
      overview:
        'Numa loja de departamentos, o Vagabundo é confundido com o gerente que planeja fugir com o dinheiro, e tudo termina numa perseguição pela escada rolante. Primeiro filme de Chaplin para a Mutual.',
    },
    en: {
      title: 'The Floorwalker',
      overview:
        'In a department store, the Tramp is mistaken for a manager planning to run off with the money, and it all ends in a chase on the escalator. Chaplin’s first film for Mutual.',
    },
  },
  {
    identifier: 'CC_1916_10_02_ThePawnshop',
    originalTitle: 'The Pawnshop',
    year: 1916,
    runtimeMinutes: null,
    licenseUrl: 'http://creativecommons.org/licenses/publicdomain/',
    language: 'en',
    pt: {
      title: 'A Casa de Penhores',
      overview:
        'Como ajudante numa casa de penhores, o Vagabundo briga com o colega, examina um despertador como se fosse um paciente e acaba frustrando um assalto.',
    },
    en: {
      title: 'The Pawnshop',
      overview:
        'Working at a pawnshop, the Tramp feuds with his coworker, examines an alarm clock as if it were a patient and ends up foiling a robbery.',
    },
  },
  {
    identifier: 'CC_1916_12_04_TheRink',
    originalTitle: 'The Rink',
    year: 1916,
    runtimeMinutes: null,
    licenseUrl: 'http://creativecommons.org/licenses/publicdomain/',
    language: 'en',
    pt: {
      title: 'O Rinque de Patinação',
      overview:
        'Garçom desastrado durante o dia, o Vagabundo se transforma num patinador elegante à noite e põe toda a festa no rinque de pernas para o ar.',
    },
    en: {
      title: 'The Rink',
      overview:
        'A clumsy waiter by day, the Tramp becomes a graceful roller skater by night and turns the whole party at the rink upside down.',
    },
  },
  {
    identifier: 'le-voyage-dans-la-lune-1902-georges-melies',
    originalTitle: 'Le Voyage dans la Lune',
    year: 1902,
    runtimeMinutes: 13,
    licenseUrl: 'http://creativecommons.org/publicdomain/mark/1.0/',
    language: 'fr',
    pt: {
      title: 'Viagem à Lua',
      overview:
        'Um congresso de astrônomos dispara um projétil rumo à Lua e encontra por lá estrelas com rosto, cogumelos gigantes e os selenitas. A fantasia de Georges Méliès que inventou boa parte dos truques do cinema.',
    },
    en: {
      title: 'A Trip to the Moon',
      overview:
        'A congress of astronomers fires a shell to the Moon and finds stars with faces, giant mushrooms and the Selenites. Georges Méliès’ fantasy that invented many of cinema’s tricks.',
    },
  },
];

/** Canal ao vivo da demonstração: o sinal é um padrão de teste enviado por `demo:live`. */
export const DEMO_CHANNEL = {
  name: 'Canal Demonstração',
  description:
    'Sinal de teste do Open Stream, enviado pelo comando demo:live. Mostra o caminho completo do ao vivo: envio por SRT, autorização, HLS e guia de programação.',
  epgChannelId: 'demonstracao.openstream',
  programs: [
    'Barras de cor',
    'Sinal de teste',
    'Intervalo',
    'Tom de 440 Hz',
    'Grade de programação',
    'Encerramento',
  ],
} as const;
