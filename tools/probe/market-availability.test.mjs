import assert from 'node:assert/strict'
import test from 'node:test'

import { isAuctionBuilding, isAuctionOpen, isMarketBuilding, isMarketTradable } from '../../src/data/market-availability.ts'

function building(overrides = {}) {
  return {
    id: 40,
    status: 'built',
    progress_percent: 100,
    template_id: 47,
    custom_name: null,
    disabled: false,
    template: {
      code: 'personal_market',
      name: '个人交易市场',
      category: 'market',
      icon: '',
      description: '',
      build_hours: 0,
    },
    ...overrides,
  }
}

test('identifies the personal market by template category or code', () => {
  assert.equal(isMarketBuilding(building()), true)
  assert.equal(isMarketBuilding(building({ template: { ...building().template, category: 'leisure' } })), true)
  assert.equal(isMarketBuilding(building({ template: { ...building().template, category: 'equipment', code: 'blacksmith' } })), false)
  assert.equal(isMarketBuilding(null), false)
})

test('only built and non-disabled markets are tradable', () => {
  assert.equal(isMarketTradable(building()), true)
  assert.equal(isMarketTradable(building({ disabled: true })), false)
  assert.equal(isMarketTradable(building({ status: 'locked' })), false)
  assert.equal(isMarketTradable(building({ status: 'building' })), false)
  assert.equal(isMarketTradable(building({ status: 'upgrading' })), false)
})

test('missing disabled flag keeps old payloads tradable', () => {
  const legacy = building()
  delete legacy.disabled
  assert.equal(isMarketTradable(legacy), true)
})

test('built non-market buildings never open the market', () => {
  assert.equal(isMarketTradable(building({ template: { ...building().template, category: 'equipment', code: 'blacksmith' } })), false)
})

function auction(overrides = {}) {
  return building({
    id: 42,
    template: { ...building().template, code: 'secret_auction', category: 'auction', name: '隐秘拍卖行' },
    ...overrides,
  })
}

test('identifies the hidden auction by category or template code', () => {
  assert.equal(isAuctionBuilding(auction()), true)
  assert.equal(isAuctionBuilding(auction({ template: { ...auction().template, category: 'general' } })), true)
  assert.equal(isAuctionBuilding(auction({ template: { ...auction().template, category: 'market', code: 'personal_market' } })), false)
  assert.equal(isAuctionBuilding(null), false)
})

test('auction opens only when built and not disabled', () => {
  assert.equal(isAuctionOpen(auction()), true)
  assert.equal(isAuctionOpen(auction({ disabled: true })), false)
  assert.equal(isAuctionOpen(auction({ status: 'locked' })), false)
  assert.equal(isAuctionOpen(auction({ status: 'building' })), false)
  assert.equal(isAuctionOpen(auction({ status: 'upgrading' })), false)
  const legacy = auction()
  delete legacy.disabled
  assert.equal(isAuctionOpen(legacy), true)
})
