import { errorForPeople, FAILURE_HELP, mutationFailure } from '@/utils/mutationFailure';

describe('mutationFailure', () => {
  it('gives the message a mutation declares', () => {
    expect(mutationFailure({ failure: "Couldn't delete this booking" })).toBe("Couldn't delete this booking");
  });
  it('stays quiet for a mutation whose screen shows its own error', () => {
    expect([mutationFailure(undefined), mutationFailure({}), mutationFailure({ failure: '' })]).toEqual([null, null, null]);
  });
});

describe('errorForPeople', () => {
  it('keeps the messages we wrote', () => {
    class VideoPostProblem extends Error {}
    expect(errorForPeople(new Error('That caption has a word we can\'t post.'))).toBe('That caption has a word we can\'t post.');
    expect(errorForPeople(new VideoPostProblem('That video is too long.'))).toBe('That video is too long.');
  });
  it('keeps a sentence from our server, not a bare status word', () => {
    const fn = (message: string) => Object.assign(new Error(message), { code: 'functions/internal' });
    expect(errorForPeople(fn("You've used this month's questions."))).toBe("You've used this month's questions.");
    expect([errorForPeople(fn('INTERNAL')), errorForPeople(fn('deadline-exceeded'))]).toEqual([FAILURE_HELP, FAILURE_HELP]);
  });
  it('hides technical ones', () => {
    const firebase = Object.assign(new Error('Firebase Storage: User does not have permission (storage/unauthorized)'), { code: 'storage/unauthorized' });
    expect(errorForPeople(firebase)).toBe(FAILURE_HELP);
    expect(errorForPeople(new TypeError('Network request failed'), 'Try later.')).toBe('Try later.');
    expect(errorForPeople(new Error('Not authenticated'))).toBe(FAILURE_HELP);
    expect(errorForPeople('nope')).toBe(FAILURE_HELP);
  });
});
