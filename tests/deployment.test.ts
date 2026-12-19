import { expect, test } from 'vitest'
import { deployment } from '../apps/api/deployment.ts'

test('local and private trial deployments retain their own login modes', () => {
  expect(deployment({})).toMatchObject({ vps: false, requireOwner: false })
  expect(deployment({ DESK_TRIAL: '1' })).toMatchObject({ vps: true, requireOwner: false })
  expect(deployment({ DESK_TRIAL: '1', DESK_REQUIRE_OWNER: '1' })).toMatchObject({
    vps: true,
    trial: true,
    requireOwner: true,
  })
})

test('VPS preparation is separate from the trial and requires the existing owner', () => {
  const settings = { DESK_TRIAL: '0', DESK_REQUIRE_OWNER: '1', DESK_VPS_STAGE: 'prepare' }
  expect(deployment(settings)).toEqual({
    live: false,
    trial: false,
    preparing: true,
    requireOwner: true,
    vps: true,
  })
  for (const invalid of [
    { DESK_TRIAL: '1' },
    { DESK_REQUIRE_OWNER: '0' },
    { DESK_VPS_STAGE: 'production' },
    { DESK_VPS_STAGE: undefined },
  ])
    expect(() => deployment({ ...settings, ...invalid })).toThrow('Invalid VPS')
})

test('live mode requires the owner and never falls back to the trial', () => {
  const live = { DESK_VPS_STAGE: 'live', DESK_REQUIRE_OWNER: '1' }
  expect(deployment(live)).toMatchObject({ vps: true, live: true, trial: false, preparing: false })
  expect(() => deployment({ ...live, DESK_TRIAL: '1' })).toThrow('Invalid VPS')
  expect(() => deployment({ DESK_VPS_STAGE: 'live' })).toThrow('Invalid VPS')
})
