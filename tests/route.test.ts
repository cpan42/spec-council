import { describe, expect, it } from 'vitest';
import { buildSessionPath, parseRoute } from '../web/src/hooks/useRoute.js';

describe('URL routing helpers', () => {
  it('parses root and /new into new council page', () => {
    expect(parseRoute('/')).toEqual({ page: 'new' });
    expect(parseRoute('/new')).toEqual({ page: 'new' });
    expect(parseRoute('/new/')).toEqual({ page: 'new' });
  });

  it('parses session routes with rounds and leader tabs', () => {
    expect(parseRoute('/sessions/sc_abc_123')).toEqual({
      page: 'session',
      sessionId: 'sc_abc_123',
      tab: 'council',
    });
    expect(parseRoute('/sessions/sc_abc_123/rounds')).toEqual({
      page: 'session',
      sessionId: 'sc_abc_123',
      tab: 'council',
    });
    expect(parseRoute('/sessions/sc_abc_123/leader')).toEqual({
      page: 'session',
      sessionId: 'sc_abc_123',
      tab: 'leader',
    });
  });

  it('builds canonical session URLs', () => {
    expect(buildSessionPath('sc_1', 'council')).toBe('/sessions/sc_1/rounds');
    expect(buildSessionPath('sc_1', 'leader')).toBe('/sessions/sc_1/leader');
  });
});
