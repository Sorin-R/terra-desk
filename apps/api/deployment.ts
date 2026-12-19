export function deployment(env: NodeJS.ProcessEnv) {
  const trial = env.DESK_TRIAL === '1'
  const preparing = env.DESK_VPS_STAGE === 'prepare'
  const live = env.DESK_VPS_STAGE === 'live'
  const requireOwner = env.DESK_REQUIRE_OWNER === '1'
  if (
    (env.DESK_VPS_STAGE !== undefined && !preparing && !live) ||
    ((preparing || live) && (trial || !requireOwner)) ||
    (requireOwner && !trial && !preparing && !live)
  )
    throw Error('Invalid VPS deployment settings. Check the Compose overlays.')
  return { trial, preparing, live, requireOwner, vps: trial || preparing || live }
}

export const { trial, preparing, live, requireOwner, vps } = deployment(process.env)
