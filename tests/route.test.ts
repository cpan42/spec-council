import { describe, expect, it } from 'vitest';
import {
  buildLeaderComparePath,
  buildLeaderNewPath,
  buildLeaderPath,
  buildMemberPath,
  buildOverviewPath,
  parseRoute,
} from '../web/src/hooks/useRoute.js';

describe('URL routing helpers', () => {
  it('parses root and /new into new council page', () => {
    expect(parseRoute('/')).toEqual({ page: 'new' });
    expect(parseRoute('/new')).toEqual({ page: 'new' });
    expect(parseRoute('/new/')).toEqual({ page: 'new' });
  });

  it('parses session overview, individual member, and individual leader routes', () => {
    expect(parseRoute('/sessions/sc_abc_123')).toEqual({
      page: 'session',
      sessionId: 'sc_abc_123',
      view: 'overview',
    });
    expect(parseRoute('/sessions/sc_abc_123/rounds')).toEqual({
      page: 'session',
      sessionId: 'sc_abc_123',
      view: 'overview',
    });
    expect(parseRoute('/sessions/sc_abc_123/members/m_1')).toEqual({
      page: 'session',
      sessionId: 'sc_abc_123',
      view: 'member',
      memberId: 'm_1',
    });
    expect(parseRoute('/sessions/sc_abc_123/leaders/new')).toEqual({
      page: 'session',
      sessionId: 'sc_abc_123',
      view: 'leader-new',
    });
    expect(parseRoute('/sessions/sc_abc_123/leader')).toEqual({
      page: 'session',
      sessionId: 'sc_abc_123',
      view: 'leader-new',
    });
    expect(parseRoute('/sessions/sc_abc_123/leaders/compare')).toEqual({
      page: 'session',
      sessionId: 'sc_abc_123',
      view: 'leader-compare',
    });
    expect(parseRoute('/sessions/sc_abc_123/leaders/rev_9')).toEqual({
      page: 'session',
      sessionId: 'sc_abc_123',
      view: 'leader',
      reviewId: 'rev_9',
    });
  });

  it('builds canonical session URLs', () => {
    expect(buildOverviewPath('sc_1')).toBe('/sessions/sc_1/rounds');
    expect(buildMemberPath('sc_1', 'm_2')).toBe('/sessions/sc_1/members/m_2');
    expect(buildLeaderNewPath('sc_1')).toBe('/sessions/sc_1/leaders/new');
    expect(buildLeaderComparePath('sc_1')).toBe('/sessions/sc_1/leaders/compare');
    expect(buildLeaderPath('sc_1', 'rev_3')).toBe('/sessions/sc_1/leaders/rev_3');
  });
});
