/**
 * Zero-dependency FeldenEngine ModuleHost adapter for ProcThreeTree.
 */

function readSignal(signals, key, fallback) {
  if (!signals) return fallback;
  const val = typeof signals.get === 'function' ? signals.get(key) : signals[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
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
  if (typeof id !== 'string' || !id) throw new TypeError('Forest module id must be a non-empty string');
  if (typeof priority !== 'number' || !Number.isFinite(priority)) throw new TypeError('priority must be a finite number');
  if (!Number.isInteger(cadence) || cadence < 1) throw new RangeError('cadence must be a positive integer');
  if (onUpdate !== undefined && typeof onUpdate !== 'function') throw new TypeError('onUpdate must be a function');

  const env = {
    windSpeed: 0,
    windDir: 0,
    season: 0,
    snowDepth: 0,
    wetness: 0,
    time: 0,
  };

  let hostCtx = null;
  let disposed = false;

  return {
    id,
    version: '2.14.0',
    priority,
    cadence,

    init(ctx) {
      disposed = false;
      hostCtx = ctx ?? null;
    },

    update(dt, ctx) {
      if (disposed) return;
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
      disposed = true;
      hostCtx = null;
    },
  };
}
