import { deviceLabel, isIos, shouldSuggestInstall } from '@core/device-label';

const UA = {
  iPhone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  iPadOld: 'Mozilla/5.0 (iPad; CPU OS 12_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  windows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
  android:
    'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36',
  linux: 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
};

describe('deviceLabel', () => {
  it.each([
    [UA.iPhone, 0, 'iPhone'],
    [UA.iPadOld, 5, 'iPad'],
    [UA.mac, 5, 'iPad'], // iPadOS 13+ claims to be a Mac, but has a touch screen
    [UA.mac, 0, 'Mac'],
    [UA.windows, 0, 'Windows'],
    [UA.android, 5, 'Android'],
    [UA.linux, 0, 'Browser'],
  ])('%s with %i touch points is %s', (userAgent, maxTouchPoints, label) => {
    expect(deviceLabel({ userAgent, maxTouchPoints })).toBe(label);
  });
});

describe('install hint', () => {
  it('is for iPhone and iPad only', () => {
    expect(isIos({ userAgent: UA.iPhone, maxTouchPoints: 5 })).toBe(true);
    expect(isIos({ userAgent: UA.android, maxTouchPoints: 5 })).toBe(false);
  });

  it('is not shown once installed (standalone)', () => {
    const iphone = { userAgent: UA.iPhone, maxTouchPoints: 5 };
    expect(shouldSuggestInstall(iphone)).toBe(true);
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    expect(shouldSuggestInstall(iphone)).toBe(false);
  });
});
