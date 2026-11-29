import type { Category, NewSeriesInput, Series } from './backlog';

export interface User {
  id: string;
  username: string;
}

export interface Credentials {
  username: string;
  password: string;
  /** Keep the user signed in on this device after the browser closes. */
  remember: boolean;
}

export interface CategoryInput {
  name: string;
  hasSchedule: boolean;
}

/**
 * Everything the UI asks of the server. Components depend on this interface,
 * so tests can pass an in-memory fake instead of making HTTP requests.
 */
export interface BacklogApi {
  /** The signed-in user, or null when there is no valid session. */
  currentUser(): Promise<User | null>;
  signUp(credentials: Credentials): Promise<User>;
  signIn(credentials: Credentials): Promise<User>;
  signOut(): Promise<void>;
  loadBacklog(): Promise<{ categories: Category[]; series: Series[] }>;
  addCategory(input: CategoryInput): Promise<Category>;
  deleteCategory(id: string): Promise<void>;
  /** Saves the tab order; `ids` lists every tab once. */
  reorderCategories(ids: string[]): Promise<void>;
  addSeries(categoryId: string, input: NewSeriesInput): Promise<Series>;
  updateSeries(series: Series): Promise<Series>;
  deleteSeries(id: string): Promise<void>;
}

/** An error response from the API; `message` is written for the user. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, 'Could not reach the server. Check your connection and try again.');
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(
      response.status,
      typeof data.error === 'string' ? data.error : 'Something went wrong.',
    );
  }
  return data as T;
}

export const httpApi: BacklogApi = {
  async currentUser() {
    try {
      return (await request<{ user: User }>('GET', '/auth/me')).user;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },
  async signUp(credentials) {
    return (await request<{ user: User }>('POST', '/auth/signup', credentials)).user;
  },
  async signIn(credentials) {
    return (await request<{ user: User }>('POST', '/auth/login', credentials)).user;
  },
  signOut: () => request('POST', '/auth/logout'),
  loadBacklog: () => request('GET', '/backlog'),
  async addCategory(input) {
    return (await request<{ category: Category }>('POST', '/categories', input)).category;
  },
  deleteCategory: (id) => request('DELETE', `/categories/${encodeURIComponent(id)}`),
  reorderCategories: (ids) => request('PUT', '/categories/order', { ids }),
  async addSeries(categoryId, input) {
    return (await request<{ series: Series }>('POST', '/series', { ...input, categoryId })).series;
  },
  async updateSeries(series) {
    return (
      await request<{ series: Series }>('PUT', `/series/${encodeURIComponent(series.id)}`, series)
    ).series;
  },
  deleteSeries: (id) => request('DELETE', `/series/${encodeURIComponent(id)}`),
};
