import type {
  ClaimResponse,
  DeskResponse,
  ErrorResponse,
  PostedResponse,
  Reveal,
  ShareKind,
  ShareResponse,
  SignResponse,
  StateResponse,
  SurveyResponse,
} from '../shared/api';
import type { Design } from '../shared/map';

const request = async <T>(path: string, body?: unknown): Promise<T> => {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data: T | ErrorResponse = await res.json();
  if (!res.ok) {
    const message =
      typeof data === 'object' &&
      data !== null &&
      'message' in data &&
      typeof data.message === 'string'
        ? data.message
        : `The claims office is not answering (HTTP ${res.status}).`;
    throw new Error(message);
  }
  return data as T;
};

/** Once set, every day-bound call plays today's map, even from an old post. */
let live = false;
export const goLive = (): void => {
  live = true;
};
const today = (path: string): string => (live ? `${path}?live=1` : path);

export const fetchState = (): Promise<StateResponse> =>
  request(today('/api/state'));
export const fetchReveal = (day: number): Promise<Reveal> =>
  request(`/api/reveal?day=${day}`);
export const postClaim = (picks: number[]): Promise<ClaimResponse> =>
  request(today('/api/claim'), { picks });
export const postPractice = (picks: number[]): Promise<Reveal> =>
  request('/api/practice', { picks });
export const fetchDesk = (): Promise<DeskResponse> => request('/api/sheriff');
export const postDesign = (design: Design): Promise<PostedResponse> =>
  request('/api/sheriff', { design });
export const postSurvey = (cell: number): Promise<SurveyResponse> =>
  request(today('/api/survey'), { cell });
export const postShare = (
  day: number,
  kind: ShareKind = 'result'
): Promise<ShareResponse> => request(today('/api/share'), { day, kind });
export const postSign = (cell: number, phrase: number): Promise<SignResponse> =>
  request(today('/api/sign'), { cell, phrase });
