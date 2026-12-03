import { installTrustedTypesPolicy, SERVICE_WORKER_SCRIPT } from '@core/trusted-types';

interface Rules {
  createScriptURL(input: string): string | null;
}

describe('installTrustedTypesPolicy', () => {
  function browserWithTrustedTypes() {
    const createPolicy = vi.fn((_name: string, rules: Rules) => rules);
    return { target: { trustedTypes: { createPolicy } }, createPolicy };
  }

  function rulesOf(createPolicy: ReturnType<typeof browserWithTrustedTypes>['createPolicy']): Rules {
    const [call] = createPolicy.mock.calls;
    if (!call) {
      throw new Error('no policy was created');
    }
    return call[1];
  }

  it('creates the default policy with script URL rules only', () => {
    const { target, createPolicy } = browserWithTrustedTypes();
    expect(installTrustedTypesPolicy(target)).toBe(true);
    expect(createPolicy).toHaveBeenCalledTimes(1);
    expect(createPolicy.mock.calls[0]?.[0]).toBe('default');
    expect(Object.keys(rulesOf(createPolicy))).toEqual(['createScriptURL']);
  });

  it('accepts exactly the service worker script Angular registers', () => {
    const { target, createPolicy } = browserWithTrustedTypes();
    installTrustedTypesPolicy(target);
    const rules = rulesOf(createPolicy);
    expect(SERVICE_WORKER_SCRIPT).toBe('ngsw-worker.js');
    expect(rules.createScriptURL(SERVICE_WORKER_SCRIPT)).toBe(SERVICE_WORKER_SCRIPT);
  });

  it.each(['https://evil.example/ngsw-worker.js', '/ngsw-worker.js', 'ngsw-worker.js?x=1', 'safety-worker.js', ''])(
    'rejects any other script URL (%s)',
    url => {
      const { target, createPolicy } = browserWithTrustedTypes();
      installTrustedTypesPolicy(target);
      expect(rulesOf(createPolicy).createScriptURL(url)).toBeNull();
    }
  );

  const ORIGIN = 'https://app.example';

  it.each(['https://app.example/worker-GCNGWBWN.js', '/worker-GCNGWBWN.js', 'worker-AB12.js'])(
    'accepts a bundled worker chunk on the app origin (%s)',
    url => {
      const { target, createPolicy } = browserWithTrustedTypes();
      installTrustedTypesPolicy(target, ORIGIN);
      expect(rulesOf(createPolicy).createScriptURL(url)).toBe(url);
    }
  );

  it.each([
    'https://evil.example/worker-GCNGWBWN.js',
    '//evil.example/worker-GCNGWBWN.js',
    'https://app.example/worker-GCNGWBWN.js?x=1',
    'https://app.example/worker-GCNGWBWN.js#x',
    'https://app.example/worker-GCNGWBWN.js?',
    'https://app.example/api/worker-GCNGWBWN.js',
    'https://app.example/worker-gcngwbwn.js',
    'https://app.example/worker-.js',
    'https://app.example/chunk-ABC.js',
    'data:text/javascript,worker-A.js',
    'blob:https://app.example/worker-A.js',
  ])('rejects anything else that looks like a worker (%s)', url => {
    const { target, createPolicy } = browserWithTrustedTypes();
    installTrustedTypesPolicy(target, ORIGIN);
    expect(rulesOf(createPolicy).createScriptURL(url)).toBeNull();
  });

  it('does nothing in a browser without Trusted Types', () => {
    expect(installTrustedTypesPolicy({})).toBe(false);
    expect(installTrustedTypesPolicy({ trustedTypes: {} })).toBe(false);
  });

  it('lets the app start when the CSP refuses the policy name', () => {
    const target = {
      trustedTypes: {
        createPolicy: () => {
          throw new TypeError('policy name not allowed');
        },
      },
    };
    expect(installTrustedTypesPolicy(target)).toBe(false);
  });

  it('runs against the real window without throwing', () => {
    expect(() => installTrustedTypesPolicy()).not.toThrow();
  });
});
