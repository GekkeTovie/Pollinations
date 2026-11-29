import { expect, test } from 'bun:test'

import { labDesktopTestUrl } from '@codebuff/common/ads/agentic-ad-lab-desktop'
import { sponsoredSkillSha256 } from '@codebuff/common/ads/sponsored-skill'
import { latestSponsoredSkill } from '@codebuff/common/ads/sponsored-skills/registry'

const { parseLabLink } = require('./agentic-lab-link.cjs')

test('Electron agrees with the shared lab handoff URL contract', () => {
  const skill = latestSponsoredSkill('supabase-persist-one-feature')!
  const ref = {
    skillId: skill.id,
    version: skill.version,
    sha256: sponsoredSkillSha256(skill),
  }
  expect(parseLabLink(labDesktopTestUrl(ref))).toEqual(ref)
  expect(
    parseLabLink(labDesktopTestUrl(ref) + '&host=https://evil.test'),
  ).toBeNull()
})
