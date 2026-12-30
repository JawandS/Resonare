import type {
  ApiKeyStatus,
  AudioMode,
  AuthStatus,
  Book,
  BookCategory,
  BookComment,
  BookCommentReply,
  BookReadBundle,
  BookSummary,
  Chapter,
  ChapterKind,
  ChapterScene,
  CostSummary,
  FeatureFlagDescriptor,
  FeatureFlags,
  PublicSharedTake,
  ReferenceStorySummary,
  SeriesSummary,
} from "../shared/types";

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  }
  return data;
}

export const api = {
  authStatus: () => requestJson<AuthStatus>("/api/auth/status"),

  login: (password: string) =>
    requestJson<AuthStatus>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ password }),
    }),

  logout: () =>
    requestJson<AuthStatus>("/api/auth/logout", {
      method: "POST",
    }),

  getApiKeyStatus: () => requestJson<ApiKeyStatus>("/api/settings/api-key"),

  saveApiKey: (apiKey: string) =>
    requestJson<ApiKeyStatus>("/api/settings/api-key", {
      method: "PUT",
      body: JSON.stringify({ apiKey }),
    }),

  clearApiKey: () =>
    requestJson<ApiKeyStatus>("/api/settings/api-key", {
      method: "DELETE",
    }),

  getCosts: () => requestJson<CostSummary>("/api/costs"),

  costsCsvUrl: () => "/api/costs?format=csv",

  getFlags: () =>
    requestJson<{ flags: FeatureFlags; descriptors: FeatureFlagDescriptor[] }>("/api/flags"),

  // Series -> Books -> Chapters -> Scenes
  listSeries: () => requestJson<{ series: SeriesSummary[] }>("/api/series"),

  createSeries: (payload: {
    title: string;
    author?: string;
    synopsis?: string;
    category?: BookCategory;
  }) =>
    requestJson<{ series: SeriesSummary }>("/api/series", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateSeries: (
    seriesId: string,
    payload: {
      title?: string;
      author?: string;
      synopsis?: string;
      artStyle?: string;
      musicalPalette?: string;
      category?: BookCategory;
    },
  ) =>
    requestJson<{ series: SeriesSummary }>(`/api/series/${encodeURIComponent(seriesId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  deleteSeries: (seriesId: string) =>
    requestJson<{ deleted: boolean }>(`/api/series/${encodeURIComponent(seriesId)}`, {
      method: "DELETE",
    }),

  resetSeriesContext: (seriesId: string, payload: { includeBooks?: boolean } = {}) =>
    requestJson<{ series: SeriesSummary }>(
      `/api/series/${encodeURIComponent(seriesId)}/reset-context`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  listBooks: () => requestJson<{ books: BookSummary[] }>("/api/books"),

  getBookRead: (bookId: string) =>
    requestJson<BookReadBundle>(`/api/books/${encodeURIComponent(bookId)}/read`),

  listBookComments: (bookId: string) =>
    requestJson<{ comments: BookComment[] }>(
      `/api/books/${encodeURIComponent(bookId)}/comments`,
    ),

  createBookComment: (
    bookId: string,
    payload: {
      chapterId: string;
      sceneId?: string | null;
      paragraphIndex: number;
      startOffset: number;
      endOffset: number;
      quote: string;
      body: string;
      authorName?: string;
    },
  ) =>
    requestJson<{ comment: BookComment }>(
      `/api/books/${encodeURIComponent(bookId)}/comments`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  updateBookComment: (
    commentId: string,
    payload: { body?: string; resolved?: boolean },
  ) =>
    requestJson<{ comment: BookComment }>(
      `/api/book-comments/${encodeURIComponent(commentId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    ),

  deleteBookComment: (commentId: string) =>
    requestJson<{ deleted: boolean }>(
      `/api/book-comments/${encodeURIComponent(commentId)}`,
      {
        method: "DELETE",
      },
    ),

  createBookCommentReply: (commentId: string, payload: { body: string; authorName?: string }) =>
    requestJson<{ reply: BookCommentReply; comment: BookComment }>(
      `/api/book-comments/${encodeURIComponent(commentId)}/replies`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  deleteBookCommentReply: (replyId: string) =>
    requestJson<{ deleted: boolean }>(
      `/api/book-comment-replies/${encodeURIComponent(replyId)}`,
      {
        method: "DELETE",
      },
    ),

  createBook: (payload: {
    title: string;
    author?: string;
    synopsis?: string;
    category?: BookCategory;
    seriesId?: string | null;
    seriesPosition?: number | null;
    readingWpm?: number;
  }) =>
    requestJson<{ book: Book }>("/api/books", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateBook: (
    bookId: string,
    payload: {
      title?: string;
      author?: string;
      synopsis?: string;
      category?: BookCategory;
      seriesId?: string | null;
      seriesPosition?: number | null;
      readingWpm?: number;
    },
  ) =>
    requestJson<{ book: Book }>(`/api/books/${encodeURIComponent(bookId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  deleteBook: (bookId: string) =>
    requestJson<{ deleted: boolean }>(`/api/books/${encodeURIComponent(bookId)}`, {
      method: "DELETE",
    }),

  resetBookContext: (bookId: string, payload: { reproduce?: boolean } = {}) =>
    requestJson<{ book: Book; reproducing: number }>(
      `/api/books/${encodeURIComponent(bookId)}/reset-context`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  createChapter: (
    bookId: string,
    payload: {
      title?: string;
      text: string;
      kind?: ChapterKind;
      direction?: string;
      autoProduce?: boolean;
    },
  ) =>
    requestJson<{ chapter: Chapter }>(`/api/books/${encodeURIComponent(bookId)}/chapters`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getChapter: (chapterId: string) =>
    requestJson<{ chapter: Chapter }>(`/api/chapters/${encodeURIComponent(chapterId)}`),

  deleteChapter: (chapterId: string) =>
    requestJson<{ deleted: boolean }>(`/api/chapters/${encodeURIComponent(chapterId)}`, {
      method: "DELETE",
    }),

  produceChapter: (chapterId: string, payload?: { force?: boolean }) =>
    requestJson<{ chapter: Chapter }>(`/api/chapters/${encodeURIComponent(chapterId)}/produce`, {
      method: "POST",
      body: JSON.stringify(payload ?? {}),
    }),

  appendSceneToChapter: (
    chapterId: string,
    payload: { title?: string; text: string; direction?: string; autoProduce?: boolean },
  ) =>
    requestJson<{ chapter: Chapter }>(`/api/chapters/${encodeURIComponent(chapterId)}/scenes`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateChapterScene: (
    sceneId: string,
    payload: { audioMode?: AudioMode; needsImage?: boolean; title?: string },
  ) =>
    requestJson<{ scene: ChapterScene; chapter: Chapter }>(
      `/api/chapter-scenes/${encodeURIComponent(sceneId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    ),

  chapterSceneAudioUrl: (sceneId: string, takeId: string, download = false) =>
    `/api/chapter-scenes/${encodeURIComponent(sceneId)}/audio/${encodeURIComponent(takeId)}${
      download ? "?download=1" : ""
    }`,

  chapterSceneImageUrl: (sceneId: string, imageId: string, download = false) =>
    `/api/chapter-scenes/${encodeURIComponent(sceneId)}/image/${encodeURIComponent(imageId)}${
      download ? "?download=1" : ""
    }`,

  // Reference stories
  listReferenceStories: () =>
    requestJson<{ chapters: ReferenceStorySummary[] }>("/api/reference-stories"),

  importReferenceToBook: (payload: {
    slug: string;
    autoProduce?: boolean;
    readingWpm?: number;
  }) =>
    requestJson<{ book: Book; chapter: Chapter }>("/api/books/import-reference", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Legacy public take share route compatibility
  getPublicSharedTake: (sceneId: string, takeId: string) =>
    requestJson<{ share: PublicSharedTake }>(
      `/api/public/share/${encodeURIComponent(sceneId)}/${encodeURIComponent(takeId)}`,
    ),
};
