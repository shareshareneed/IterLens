export const colorGroups: Record<string, string[]> = {
  背景与边框: [
    'bg-page',
    'bg-card',
    'bg-elevated',
    'bg-hover',
    'border-subtle',
    'border-strong',
    'texture',
    'overlay',
  ],
  文字与强调: ['text-primary', 'text-secondary', 'text-tertiary', 'accent', 'on-accent'],
  状态: [
    'running',
    'running-bg',
    'stalled',
    'stalled-bg',
    'finished',
    'finished-bg',
    'offline',
    'offline-bg',
  ],
  图表与提示框: [
    'chart-grid',
    'tooltip-bg',
    'tooltip-text',
    'tooltip-border',
    ...Array.from({ length: 8 }, (_, i) => `chart-${i + 1}`),
  ],
};
export const colorKeys = Object.values(colorGroups).flat();
export const presetNames = [
  'grove', 'flare', 'volt', 'vector', 'alloy', 'frost',
  'tide', 'clay', 'iris', 'glacier', 'aurora', 'mono', 'solar', 'contrast',
] as const;
export type Preset = (typeof presetNames)[number];
export type Mode = 'dark' | 'light';
export type Theme = {
  version: 1;
  preset: Preset;
  mode: Mode;
  colors: Record<string, string>;
  runColors: Record<string, string>;
};
const dark = {
  'bg-page': '#101114',
  'bg-card': '#1b1d22',
  'bg-elevated': '#292c33',
  'bg-hover': '#333740',
  'border-subtle': '#30333b',
  'border-strong': '#565c69',
  texture: '#43607e',
  overlay: '#03070e',
  'text-primary': '#f5f6fa',
  'text-secondary': '#c5c9d2',
  'text-tertiary': '#a1a7b5',
  accent: '#83b1ff',
  'on-accent': '#07131f',
  running: '#67deaf',
  'running-bg': '#16382f',
  stalled: '#f2c474',
  'stalled-bg': '#352b19',
  finished: '#adbad2',
  'finished-bg': '#232d40',
  offline: '#fa99b1',
  'offline-bg': '#3a2030',
  'chart-grid': '#31343c',
  'tooltip-bg': '#23262d',
  'tooltip-text': '#f5f6fa',
  'tooltip-border': '#565c69',
};
const light = {
  'bg-page': '#f5f6f8',
  'bg-card': '#ffffff',
  'bg-elevated': '#eef1f6',
  'bg-hover': '#e5eaf2',
  'border-subtle': '#e2e5ec',
  'border-strong': '#8096ad',
  texture: '#91aac0',
  overlay: '#10233a',
  'text-primary': '#171a21',
  'text-secondary': '#434956',
  'text-tertiary': '#626a79',
  accent: '#155ac9',
  'on-accent': '#ffffff',
  running: '#136448',
  'running-bg': '#e2f4eb',
  stalled: '#81530b',
  'stalled-bg': '#fff3da',
  finished: '#4a5d7d',
  'finished-bg': '#e6edf7',
  offline: '#ad2948',
  'offline-bg': '#fce7ee',
  'chart-grid': '#d5e0ec',
  'tooltip-bg': '#ffffff',
  'tooltip-text': '#171a21',
  'tooltip-border': '#8096ad',
};
const palettes = {
  dark: ['#6dd8ee', '#a9a4ff', '#67deaf', '#e6b578', '#ef9cbd', '#79b8ff', '#c7d68b', '#b6bdcf'],
  light: ['#006d97', '#6546b9', '#16724d', '#925b11', '#a13a6d', '#245ab0', '#63751a', '#53647f'],
};
const levelInks = {
  dark: [
    '#7f9cb9',
    '#ba9de0',
    '#74c5d7',
    '#698fe6',
    '#68bba3',
    '#bdcf87',
    '#e6a26e',
    '#c489b6',
    '#e8837a',
    '#ead4a0',
  ],
  light: [
    '#607a94',
    '#905bad',
    '#24889b',
    '#435ab5',
    '#31846d',
    '#72893b',
    '#b6682b',
    '#975286',
    '#bc504e',
    '#967616',
  ],
};

// Eight experiment colors followed by the last two curriculum levels.
// Keep the original accent for solid controls. Small links can use a higher-contrast ink.
type Scheme = {
  colors: Record<string, string>;
  series: string[];
  ink?: string;
  offlineMark?: string;
  highlight?: string;
};
const schemes: Partial<Record<Preset, Record<Mode, Scheme>>> = {
  grove: {
    dark: {
      colors: {
        'bg-page': '#080808', 'bg-card': '#151715', 'bg-elevated': '#1e221f', 'bg-hover': '#262e28',
        'border-subtle': '#2b302d', 'border-strong': '#69756c', 'chart-grid': '#2d3731',
        'text-primary': '#f6faf7', 'text-secondary': '#dadadb', 'text-tertiary': '#a1ada4',
        accent: '#47c86d', 'on-accent': '#071a0e', running: '#87e7a3', 'running-bg': '#16331e',
      },
      series: ['#47c86d', '#a5adff', '#f4b667', '#55cadd', '#d58fc4', '#8eabcc', '#cfdd77', '#eb8071', '#9a8bf2', '#63d6b0'],
    },
    light: {
      colors: {
        'bg-page': '#dde7df', 'bg-card': '#f7faf6', 'bg-elevated': '#edf4ec', 'bg-hover': '#d9e9db',
        'border-subtle': '#ccd9cd', 'border-strong': '#718b77', 'chart-grid': '#d5e0d5',
        'text-primary': '#0d291a', 'text-secondary': '#304e3c', 'text-tertiary': '#475e4e',
        accent: '#1b412d', 'on-accent': '#ffffff', running: '#12632b', 'running-bg': '#d9f2da',
      },
      highlight: '#30bd19',
      series: ['#237445', '#575ccb', '#ae5a20', '#128295', '#b14382', '#467397', '#748021', '#c13442', '#8d55b9', '#18856d'],
    },
  },
  flare: {
    dark: {
      colors: {
        'bg-page': '#14242b', 'bg-card': '#263844', 'bg-elevated': '#2c414c', 'bg-hover': '#334a56',
        'border-subtle': '#374e59', 'border-strong': '#829aa5', 'chart-grid': '#40535c',
        'text-primary': '#f7fafb', 'text-secondary': '#d2dde0', 'text-tertiary': '#b5c6cc',
        accent: '#f2743a', 'on-accent': '#1a100c', texture: '#a0a1a3',
      },
      ink: '#ffbe96',
      series: ['#ff9d52', '#54cbcc', '#c5a3fd', '#add67b', '#7eaaff', '#ed94b0', '#f3d77e', '#92b8c2', '#ff7977', '#74dfb2'],
    },
    light: {
      colors: {
        'bg-page': '#fff8f2', 'bg-card': '#ffffff', 'bg-elevated': '#fcf0e7', 'bg-hover': '#fae6d9',
        'border-subtle': '#efded1', 'border-strong': '#9b7865', 'chart-grid': '#ede1d8',
        'text-primary': '#190300', 'text-secondary': '#543b31', 'text-tertiary': '#70594f',
        accent: '#c34104', 'on-accent': '#ffffff',
      },
      ink: '#a93506', highlight: '#fb5e0d',
      series: ['#ce4a0a', '#168080', '#8d5abb', '#688027', '#395fb2', '#af417b', '#a07711', '#547589', '#c23b46', '#1c875a'],
    },
  },
  volt: {
    dark: {
      colors: {
        'bg-page': '#0f0f0f', 'bg-card': '#1b1b1b', 'bg-elevated': '#282828', 'bg-hover': '#343434',
        'border-subtle': '#303030', 'border-strong': '#707070', 'chart-grid': '#393939',
        'text-primary': '#fafafa', 'text-secondary': '#d0d0d0', 'text-tertiary': '#ababab',
        accent: '#e1fd09', 'on-accent': '#121308', running: '#bef09f', 'running-bg': '#26331e',
      },
      series: ['#e1fd09', '#ae9cff', '#68d5c3', '#f3a469', '#80b1ff', '#e992b5', '#79c885', '#b7c6d0', '#fc8177', '#eacc89'],
    },
    light: {
      colors: {
        'bg-page': '#d0d0d0', 'bg-card': '#ffffff', 'bg-elevated': '#f0f0f0', 'bg-hover': '#e9e9e9',
        'border-subtle': '#dedede', 'border-strong': '#747474', 'chart-grid': '#e0e0e0',
        'text-primary': '#141414', 'text-secondary': '#353535', 'text-tertiary': '#505050',
        accent: '#242424', 'on-accent': '#ffffff', 'offline-bg': '#f5babc', offline: '#88162b',
      },
      highlight: '#f7ff09',
      series: ['#7c8310', '#8054bd', '#14847c', '#b95012', '#366cba', '#b44879', '#3d8438', '#53687b', '#c23c44', '#986508'],
    },
  },
  vector: {
    dark: {
      colors: {
        'bg-page': '#041815', 'bg-card': '#062320', 'bg-elevated': '#10322e', 'bg-hover': '#163d37',
        'border-subtle': '#1f413c', 'border-strong': '#638781', 'chart-grid': '#20423d',
        'text-primary': '#f4faf8', 'text-secondary': '#d2ded9', 'text-tertiary': '#b4b9b4',
        accent: '#58eb04', 'on-accent': '#062320', running: '#69e6be', 'running-bg': '#143c32',
      },
      series: ['#58eb04', '#a29cff', '#55d7eb', '#ffa166', '#729bfd', '#f88ba8', '#e7df75', '#9dbab7', '#ca89e9', '#5fce9a'],
    },
    light: {
      colors: {
        'bg-page': '#dbe1e4', 'bg-card': '#f2f7f8', 'bg-elevated': '#e9eff4', 'bg-hover': '#dfe6ec',
        'border-subtle': '#ced7da', 'border-strong': '#75868b', 'chart-grid': '#d5dfe4',
        'text-primary': '#10161c', 'text-secondary': '#35424f', 'text-tertiary': '#505d68',
        accent: '#5946d0', 'on-accent': '#ffffff', running: '#245614', 'running-bg': '#c6fa68',
        stalled: '#653d00', 'stalled-bg': '#ffcd77', finished: '#274154', 'finished-bg': '#bde9fa',
      },
      highlight: '#bfcafb',
      series: ['#5344ce', '#038599', '#ad6111', '#9c4eaf', '#568314', '#bf3967', '#356bb7', '#15836d', '#c14e3a', '#7c6718'],
    },
  },
  alloy: {
    dark: {
      colors: {
        'bg-page': '#111214', 'bg-card': '#1e2023', 'bg-elevated': '#282a2f', 'bg-hover': '#33353c',
        'border-subtle': '#363940', 'border-strong': '#74767d', 'chart-grid': '#383b42',
        'text-primary': '#ebecee', 'text-secondary': '#d3d4d7', 'text-tertiary': '#bcbbbf',
        accent: '#ff515a', 'on-accent': '#170204',
      },
      ink: '#ff959a',
      series: ['#ff626b', '#70abe9', '#ecbe64', '#a98afd', '#67c7b4', '#e893c0', '#b9d179', '#a1adbf', '#ff9959', '#67d1ea'],
    },
    light: {
      colors: {
        'bg-page': '#ebecee', 'bg-card': '#fafbfc', 'bg-elevated': '#edeef0', 'bg-hover': '#e1e2e6',
        'border-subtle': '#d8dade', 'border-strong': '#767980', 'chart-grid': '#dcdde0', texture: '#bcbbbf',
        'text-primary': '#17181b', 'text-secondary': '#41454e', 'text-tertiary': '#565a62',
        accent: '#d71019', 'on-accent': '#ffffff', offline: '#802351', 'offline-bg': '#fbe3ee',
      },
      ink: '#b00e18',
      series: ['#d71019', '#3a6bbc', '#9b700b', '#764fc7', '#09806a', '#a23777', '#637d21', '#52687d', '#bc5416', '#198196'],
    },
  },
  frost: {
    dark: {
      colors: {
        'bg-page': '#131927', 'bg-card': '#202939', 'bg-elevated': '#2c3546', 'bg-hover': '#323d53',
        'border-subtle': '#354157', 'border-strong': '#7b89a6', 'chart-grid': '#3b4860',
        'text-primary': '#f0f1f6', 'text-secondary': '#d1d8e6', 'text-tertiary': '#b0bdd2',
        accent: '#fdf4a5', 'on-accent': '#19233a',
      },
      series: ['#fdf4a5', '#82aff7', '#ed93ab', '#5fd6be', '#bd9df5', '#f4ab60', '#91bace', '#bbd871', '#ff8873', '#e499db'],
    },
    light: {
      colors: {
        'bg-page': '#f0f1f6', 'bg-card': '#fafbff', 'bg-elevated': '#e5eaf3', 'bg-hover': '#dce3f1',
        'border-subtle': '#c2cadd', 'border-strong': '#7d86a0', 'chart-grid': '#d8deed',
        'text-primary': '#111a2c', 'text-secondary': '#374359', 'text-tertiary': '#505d77',
        accent: '#243c64', 'on-accent': '#ffffff', 'stalled-bg': '#fdf4a5',
      },
      highlight: '#fdf4a5',
      series: ['#243c64', '#a16c08', '#c23966', '#188168', '#7945a8', '#c34d13', '#417cb5', '#667f26', '#b94039', '#a44998'],
    },
  },
  tide: {
    dark: {
      colors: {
        'bg-page': '#0f172a', 'bg-card': '#1e293b', 'bg-elevated': '#243247', 'bg-hover': '#29394f',
        'border-subtle': '#334155', 'border-strong': '#7289a6', 'chart-grid': '#354861',
        'text-primary': '#e2e8f0', 'text-secondary': '#bbccdf', 'text-tertiary': '#94a3b8',
        accent: '#38bdf8', 'on-accent': '#071c30',
        running: '#10b981', 'running-bg': '#0e332e', stalled: '#f59e0b', 'stalled-bg': '#392c18',
        finished: '#a7c5e6', 'finished-bg': '#243854', offline: '#ff9292', 'offline-bg': '#422330',
      },
      offlineMark: '#ef4444',
      series: ['#48c6f7', '#c6a5ff', '#57d8ad', '#edb16b', '#7f9ef7', '#f094bb', '#c0da7c', '#84a6bf', '#fc8a78', '#ffda85'],
    },
    light: {
      colors: {
        'bg-page': '#eff5fa', 'bg-card': '#fcfeff', 'bg-elevated': '#e8f2f9', 'bg-hover': '#dcebf5',
        'border-subtle': '#cbdde9', 'border-strong': '#66839c', 'chart-grid': '#d5e4ee',
        'text-primary': '#102539', 'text-secondary': '#364f65', 'text-tertiary': '#4c6478',
        accent: '#036288', 'on-accent': '#ffffff', running: '#046349', offline: '#a02c41',
      },
      series: ['#047ca6', '#8055b5', '#14826d', '#b56219', '#4061ba', '#af407e', '#718221', '#526c85', '#c44c42', '#907112'],
    },
  },
  clay: {
    dark: {
      colors: {
        'bg-page': '#191615', 'bg-card': '#252120', 'bg-elevated': '#302a27', 'bg-hover': '#3c332d',
        'border-subtle': '#473c36', 'border-strong': '#937f72', 'chart-grid': '#453934',
        'text-primary': '#f6efe8', 'text-secondary': '#dbcfc7', 'text-tertiary': '#b8a89d',
        accent: '#ff9a70', 'on-accent': '#2a130c',
        running: '#74cfab', 'running-bg': '#1a372b', stalled: '#f3be72', 'stalled-bg': '#412b18',
        finished: '#c8b9a9', 'finished-bg': '#3c342d', offline: '#ff9088', 'offline-bg': '#452525',
      },
      series: ['#f89971', '#63c4b4', '#e2bd66', '#8fafe6', '#de91b1', '#abc773', '#be9ade', '#6ed6e9', '#fc777e', '#c5b298'],
    },
    light: {
      colors: {
        'bg-page': '#fafbf9', 'bg-card': '#ffffff', 'bg-elevated': '#f8f4ef', 'bg-hover': '#f4ebe3',
        'border-subtle': '#e5e7eb', 'border-strong': '#93786a', 'chart-grid': '#e8e1da',
        'text-primary': '#111827', 'text-secondary': '#514741', 'text-tertiary': '#636872',
        accent: '#c4502a', 'on-accent': '#ffffff',
        running: '#076549', 'running-bg': '#def5e9', stalled: '#92400e', 'stalled-bg': '#fff0d9',
        finished: '#674f40', 'finished-bg': '#f3ebe5', offline: '#bb292b', 'offline-bg': '#ffebe7',
      },
      ink: '#9e381b',
      offlineMark: '#dc2626',
      series: ['#c4502a', '#15786d', '#a67711', '#486ba2', '#a24169', '#647f35', '#8c5da5', '#287fa0', '#cb314a', '#816853'],
    },
  },
  iris: {
    dark: {
      colors: {
        'bg-page': '#0b0f19', 'bg-card': '#161b27', 'bg-elevated': '#202637', 'bg-hover': '#2b3045',
        'border-subtle': '#1f2937', 'border-strong': '#707b95', 'chart-grid': '#2c3449',
        'text-primary': '#f1f5f9', 'text-secondary': '#caceda', 'text-tertiary': '#9ca3af',
        accent: '#866dee', 'on-accent': '#080514',
        running: '#40eb85', 'running-bg': '#103329', stalled: '#ffa00c', 'stalled-bg': '#382811',
        finished: '#b8b5dc', 'finished-bg': '#292742', offline: '#ff866f', 'offline-bg': '#402323',
      },
      ink: '#baaaff',
      offlineMark: '#e52a01',
      series: ['#a08af9', '#ffb54f', '#68c3e6', '#ee87b9', '#5ed3a0', '#829ffe', '#f18a74', '#b9d472', '#d69dee', '#a3b5ce'],
    },
    light: {
      colors: {
        'bg-page': '#f5f4fa', 'bg-card': '#ffffff', 'bg-elevated': '#f0edf8', 'bg-hover': '#e9e4f7',
        'border-subtle': '#dfdbeb', 'border-strong': '#827999', 'chart-grid': '#e1deee',
        'text-primary': '#211c34', 'text-secondary': '#49435d', 'text-tertiary': '#625e75',
        accent: '#6041bc', 'on-accent': '#ffffff', finished: '#5e5089', 'finished-bg': '#ede8fa',
      },
      series: ['#6848c5', '#a06a0b', '#137797', '#b54181', '#118465', '#416abb', '#bf4f30', '#658124', '#994eb2', '#586f89'],
    },
  },
  glacier: {
    dark: {
      colors: {
        'bg-page': '#101825', 'bg-card': '#192536', 'bg-elevated': '#213145', 'bg-hover': '#29384f',
        'border-subtle': '#324864', 'border-strong': '#7086a4', 'chart-grid': '#344760',
        'text-primary': '#edf5ff', 'text-secondary': '#c2d3ed', 'text-tertiary': '#99afc8',
        accent: '#7bacff', 'on-accent': '#091833', running: '#4dd5a3', offline: '#ff94ad',
      },
      series: ['#7baeff', '#f790bd', '#60ceb9', '#f3b56c', '#bc9df1', '#a7cf72', '#fb8f84', '#55d4ec', '#acb5d0', '#f5d382'],
    },
    light: {
      colors: {
        'bg-page': '#f4f6fa', 'bg-card': '#fafbfd', 'bg-elevated': '#ebf5ff', 'bg-hover': '#e5edfa',
        'border-subtle': '#dde3ee', 'border-strong': '#7184a2', 'chart-grid': '#dce6f4',
        'text-primary': '#0f172a', 'text-secondary': '#394d69', 'text-tertiary': '#576983',
        accent: '#3b82f6', 'on-accent': '#07152b',
        running: '#06634a', 'running-bg': '#ddf6ed', stalled: '#84510b', 'stalled-bg': '#fff3db',
        finished: '#415d92', 'finished-bg': '#e3eefd', offline: '#b12852', 'offline-bg': '#ffe9f1',
      },
      ink: '#194fbb',
      series: ['#3576e5', '#d83b87', '#0e8476', '#b66b19', '#8156c2', '#62822b', '#c64843', '#1080a9', '#657497', '#927710'],
    },
  },
};

// A pale or fluorescent fill can carry dark text even when it cannot draw a legible line.
export function highlightFill({ preset, mode, colors }: Theme) {
  const scheme = schemes[preset]?.[mode];
  return scheme?.highlight && colors.accent === scheme.colors.accent ? scheme.highlight : colors.accent;
}

export function accentInk({ preset, mode, colors }: Theme) {
  const scheme = schemes[preset]?.[mode];
  return scheme?.ink && colors.accent === scheme.colors.accent ? scheme.ink : colors.accent;
}

export function offlineMark({ preset, mode, colors }: Theme) {
  const scheme = schemes[preset]?.[mode];
  return scheme?.offlineMark && colors.offline === scheme.colors.offline ? scheme.offlineMark : colors.offline;
}

export function curriculumMeanColor({ colors, mode, preset, runColors }: Theme, runId: string) {
  const sixth = colors['chart-6'];
  const palette = schemes[preset]?.[mode].series ?? palettes[mode];
  return runColors[runId] || (sixth === palette[5] ? colors.accent : sixth);
}

// A level keeps its ink when new levels arrive. Respect custom and accessible chart swatches.
export function levelColor({ colors, mode, preset }: Theme, level: number) {
  const custom = colors['chart-' + (level + 1)];
  const series = schemes[preset]?.[mode].series;
  if (series && level < series.length) return custom || series[level];
  if (custom && custom !== palettes[mode][level]) return custom;
  return levelInks[mode][level] ?? `hsl(${(level * 137.5) % 360}, 56%, ${mode === 'dark' ? 64 : 38}%)`;
}

export function presetTheme(preset: Preset = 'aurora', mode: Mode = 'dark'): Theme {
  const colors: Record<string, string> = { ...(mode === 'dark' ? dark : light) };
  if (preset === 'mono')
    Object.assign(
      colors,
      mode === 'dark'
        ? {
            'bg-page': '#101215',
            'bg-card': '#181b20',
            'bg-elevated': '#23272e',
            'bg-hover': '#2d323b',
            'border-subtle': '#3a414d',
            'border-strong': '#697587',
            accent: '#c4d2e5',
            'text-primary': '#f3f5f8',
            'text-secondary': '#c0c7d1',
            'text-tertiary': '#9da8b8',
          }
        : {
            'bg-page': '#f2f3f5',
            'bg-elevated': '#e7e9ee',
            'bg-hover': '#dce0e6',
            accent: '#35445c',
            'text-primary': '#161d29',
            'text-secondary': '#3d485a',
            'text-tertiary': '#586477',
          },
    );
  if (preset === 'solar')
    Object.assign(
      colors,
      mode === 'dark'
        ? {
            'bg-page': '#171315',
            'bg-card': '#211c1d',
            'bg-elevated': '#30282a',
            'bg-hover': '#3a3031',
            'border-subtle': '#493d3c',
            'border-strong': '#806a61',
            accent: '#f0bd7b',
            'text-primary': '#fff0df',
            'text-secondary': '#d9c5b2',
            'text-tertiary': '#bba693',
            'tooltip-bg': '#30282a',
            'chart-grid': '#483937',
          }
        : {
            'bg-page': '#faf6ef',
            'bg-card': '#fffdf8',
            'bg-elevated': '#f0e8db',
            'bg-hover': '#e8ddcd',
            'border-subtle': '#d7c7b3',
            'border-strong': '#9e826b',
            accent: '#87510e',
            'text-primary': '#30231c',
            'text-secondary': '#574235',
            'text-tertiary': '#6c5849',
            'tooltip-bg': '#fffdf8',
            'chart-grid': '#e0d4c3',
          },
    );
  if (preset === 'contrast')
    Object.assign(
      colors,
      mode === 'dark'
        ? {
            'bg-page': '#000000',
            'bg-card': '#080e16',
            'bg-elevated': '#152338',
            'bg-hover': '#263a54',
            'border-subtle': '#6b87a6',
            'border-strong': '#b7d2ed',
            'text-primary': '#ffffff',
            'text-secondary': '#e1edfa',
            'text-tertiary': '#bed4ec',
            accent: '#72eaff',
            'chart-grid': '#60758f',
          }
        : {
            'bg-page': '#ffffff',
            'bg-card': '#ffffff',
            'bg-elevated': '#e5edf7',
            'bg-hover': '#d1e0ef',
            'border-subtle': '#61748b',
            'border-strong': '#172f4c',
            'text-primary': '#000000',
            'text-secondary': '#122942',
            'text-tertiary': '#30475f',
            accent: '#00488c',
            'chart-grid': '#8b9fb5',
          },
    );
  const scheme = schemes[preset]?.[mode];
  if (scheme) {
    Object.assign(colors, scheme.colors);
    colors['tooltip-bg'] = colors['bg-card'];
  }
  (scheme?.series ?? palettes[mode]).slice(0, 8).forEach((c, i) => (colors[`chart-${i + 1}`] = c));
  colors['tooltip-text'] = colors['text-primary'];
  colors['tooltip-border'] = colors['border-strong'];
  return { version: 1, preset, mode, colors, runColors: {} };
}
export function parseTheme(value: unknown): Theme {
  if (!value || typeof value !== 'object') throw Error('Invalid theme JSON');
  const x = value as Theme;
  if (
    x.version !== 1 ||
    !presetNames.includes(x.preset) ||
    !['dark', 'light'].includes(x.mode) ||
    !x.colors ||
    !x.runColors
  )
    throw Error('Invalid theme schema');
  const theme = presetTheme(x.preset, x.mode);
  for (const key of colorKeys) {
    if (!/^#[0-9a-f]{6}$/i.test(x.colors[key] || '')) throw Error(`Invalid color: ${key}`);
    theme.colors[key] = x.colors[key];
  }
  const entries = Object.entries(x.runColors);
  if (entries.length > 5000) throw Error('Too many run overrides');
  for (const [id, color] of entries) {
    if (
      id.length > 200 ||
      !/^#[0-9a-f]{6}$/i.test(color) ||
      ['__proto__', 'constructor', 'prototype'].includes(id)
    )
      throw Error('Invalid run color');
    theme.runColors[id] = color;
  }
  return theme;
}
export function luminance(hex: string) {
  const c = hex
    .slice(1)
    .match(/../g)!
    .map((v) => parseInt(v, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
}
export function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function contrastWarnings(theme: Theme) {
  const c: Theme['colors'] = { ...theme.colors, 'accent-ink': accentInk(theme) },
    pairs = [
      ...['bg-page', 'bg-card', 'bg-elevated', 'bg-hover'].flatMap((bg) =>
        ['text-primary', 'text-secondary', 'text-tertiary', 'accent-ink'].map((fg) => [fg, bg]),
      ),
      ['on-accent', 'accent'],
      ['tooltip-text', 'tooltip-bg'],
      ...['running', 'stalled', 'finished', 'offline'].map((x) => [x, `${x}-bg`]),
    ];
  return pairs.map(([fg, bg]) => ({ fg, bg, ratio: contrast(c[fg], c[bg]) })).filter((p) => p.ratio < 4.5);
}
export const accessiblePalette = {
  dark: ['#56b4e9', '#e69f00', '#48cfa7', '#eadd7a', '#71a9ff', '#f0aa74', '#dca5d1', '#d4e0ec'],
  light: ['#006b9d', '#955e00', '#006e51', '#766000', '#165bc3', '#a74500', '#974274', '#48576b'],
};

// Keep manual choices, then disambiguate hash collisions within this comparison.
export function comparisonColors(theme: Theme, runs: { id: string; preferred: string }[]) {
  const palette = Array.from({ length: 8 }, (_, i) => theme.colors['chart-' + (i + 1)]);
  const used = new Set(runs.map((run) => theme.runColors[run.id]).filter(Boolean));
  const result = new Map<string, string>();
  for (const { id, preferred } of runs) {
    const color =
      theme.runColors[id] ||
      (used.has(preferred) ? palette.find((c) => !used.has(c)) : preferred) ||
      preferred;
    used.add(color);
    result.set(id, color);
  }
  return result;
}
