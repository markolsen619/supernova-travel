import appJson from '../../app.json';

describe('referral links open the app on Android', () => {
  it('has /r/ intent filters on both hosts', () => {
    const json = JSON.stringify(appJson.expo.android);
    expect(json).toMatch(/"host":"supernova-a2125\.web\.app","pathPrefix":"\/r\/"/);
    expect(json).toMatch(/"host":"supernovatravel\.xyz","pathPrefix":"\/r\/"/);
  });
});
