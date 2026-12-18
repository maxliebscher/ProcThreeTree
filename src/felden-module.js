/**
 * Zero-dependency FeldenEngine ModuleHost adapter for ProcThreeTree.
 */

function readSignal(signals, key, fallback) {
  if (!signals) return fallback;
  const val = typeof signals.get === 'function' ? signals.get(key) : signals[key];
  return val !== undefined ? val : fallback;
}

export function tagStaticTrunk(group) {
  if (!group) return group;
  if (!group.userData) {
    group.userData = {};
  }
  group.userData.staticSubtree = true;
  group.userData.staticShadow = true;
  return group;
}

export function createForestModule({
  id = 'procthreetree',
  priority = 10,
  cadence = 1,
  onUpdate,
} = {}) {
  const env = {
    windSpeed: 0,
    windDir: 0,
    season: 0,
    snowDepth: 0,
    wetness: 0,
    time: 0,
  };

  let hostCtx = null;

  return {
    id,
    version: '2.14.0',
    priority,
    cadence,

    init(ctx) {
      hostCtx = ctx ?? null;
    },

    update(dt, ctx) {
      const activeCtx = ctx ?? hostCtx;
      const signals = activeCtx?.signals;

      env.windSpeed = readSignal(signals, 'windSpeed', env.windSpeed);
      env.windDir = readSignal(signals, 'windDir', env.windDir);
      env.season = readSignal(signals, 'season', env.season);
      env.snowDepth = readSignal(signals, 'snowDepth', env.snowDepth);
      env.wetness = readSignal(signals, 'wetness', env.wetness);
      env.time = readSignal(signals, 'time', env.time);

      onUpdate?.(env, dt, activeCtx);
    },

    dispose() {
      hostCtx = null;
    },
  };
}
