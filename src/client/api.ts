import type {
  ApiKeyStatus,
  AudioMode,
  AuthStatus,
  CostEvent,
  CostSummary,
  FeatureFlagDescriptor,
  FeatureFlags,
  MusicalBrief,
  PublicSharedTake,
  ReferenceStorySummary,
  Scene,
  SceneImage,
  SceneSummary,
  VocalMode,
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

  getFlags: () =>
    requestJson<{ flags: FeatureFlags; descriptors: FeatureFlagDescriptor[] }>("/api/flags"),

  listReferenceStories: () =>
    requestJson<{ chapters: ReferenceStorySummary[] }>("/api/reference-stories"),

  importReferenceStory: (slug: string) =>
    requestJson<{ scene: Scene }>(
      `/api/reference-stories/${encodeURIComponent(slug)}/import`,
      { method: "POST" },
    ),

  costsCsvUrl: () => "/api/costs?format=csv",

  listScenes: () => requestJson<{ scenes: SceneSummary[] }>("/api/scenes"),

  getScene: (id: string) => requestJson<{ scene: Scene }>(`/api/scenes/${encodeURIComponent(id)}`),

  createScene: (payload: {
    title?: string;
    sceneText: string;
    direction?: string;
    minSeconds: number;
    maxSeconds: number;
    readingWpm: number;
    vocalMode: VocalMode;
    audioMode?: AudioMode;
    musicalBrief?: MusicalBrief | null;
  }) =>
    requestJson<{ scene: Scene }>("/api/scenes", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateScene: (
    id: string,
    payload: {
      title?: string;
      sceneText?: string;
      direction?: string;
      minSeconds?: number;
      maxSeconds?: number;
      readingWpm?: number;
      vocalMode?: VocalMode;
      audioMode?: AudioMode;
      musicalBrief?: MusicalBrief | null;
      activeTakeId?: string | null;
      activeImageId?: string | null;
    },
  ) =>
    requestJson<{ scene: Scene }>(`/api/scenes/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  deleteScene: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/scenes/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  deleteTake: (sceneId: string, takeId: string) =>
    requestJson<{ deleted: boolean; scene: Scene }>(
      `/api/scenes/${encodeURIComponent(sceneId)}/takes/${encodeURIComponent(takeId)}`,
      { method: "DELETE" },
    ),

  analyzeScene: (
    id: string,
    payload: {
      title?: string;
      sceneText: string;
      direction: string;
      minSeconds: number;
      maxSeconds: number;
      readingWpm: number;
      vocalMode: VocalMode;
    },
  ) =>
    requestJson<{ scene: Scene; musicalBrief: MusicalBrief; costEvent: CostEvent }>(
      `/api/scenes/${encodeURIComponent(id)}/analyze`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  generateMusic: (
    id: string,
    payload: {
      title?: string;
      sceneText: string;
      direction: string;
      minSeconds: number;
      maxSeconds: number;
      readingWpm: number;
      vocalMode: VocalMode;
      audioMode?: AudioMode;
      musicalBrief?: MusicalBrief | null;
    },
  ) =>
    requestJson<{ scene: Scene }>(`/api/scenes/${encodeURIComponent(id)}/generate`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  chunkScene: (
    id: string,
    payload: {
      title?: string;
      sceneText: string;
      direction: string;
      minSeconds: number;
      maxSeconds: number;
      readingWpm: number;
      vocalMode: VocalMode;
    },
  ) =>
    requestJson<{ scene: Scene; costEvent: CostEvent }>(
      `/api/scenes/${encodeURIComponent(id)}/chunk`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  clearSegments: (id: string) =>
    requestJson<{ deleted: boolean; scene: Scene }>(
      `/api/scenes/${encodeURIComponent(id)}/segments`,
      { method: "DELETE" },
    ),

  updateSegment: (
    sceneId: string,
    segmentId: string,
    payload: {
      title?: string;
      audioMode?: AudioMode;
      visualCue?: string;
      musicalBrief?: MusicalBrief | null;
      activeTakeId?: string | null;
      activeImageId?: string | null;
    },
  ) =>
    requestJson<{ scene: Scene }>(
      `/api/scenes/${encodeURIComponent(sceneId)}/segments/${encodeURIComponent(segmentId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    ),

  generateSegmentAudio: (
    sceneId: string,
    segmentId: string,
    payload?: { audioMode?: AudioMode },
  ) =>
    requestJson<{ scene: Scene }>(
      `/api/scenes/${encodeURIComponent(sceneId)}/segments/${encodeURIComponent(segmentId)}/generate`,
      {
        method: "POST",
        body: JSON.stringify(payload ?? {}),
      },
    ),

  generateSegmentImage: (sceneId: string, segmentId: string) =>
    requestJson<{ scene: Scene; image: SceneImage; costEvent: CostEvent }>(
      `/api/scenes/${encodeURIComponent(sceneId)}/segments/${encodeURIComponent(segmentId)}/image`,
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    ),

  generateAllSegments: (
    sceneId: string,
    payload: { includeArt?: boolean; force?: boolean },
  ) =>
    requestJson<{ scene: Scene; queuedAudio: number; queuedArt: number }>(
      `/api/scenes/${encodeURIComponent(sceneId)}/segments/generate-all`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  editTrack: (id: string, payload: { instruction: string; baseTakeId?: string }) =>
    requestJson<{ scene: Scene }>(`/api/scenes/${encodeURIComponent(id)}/edit`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  audioUrl: (sceneId: string, takeId: string, download = false) =>
    `/api/scenes/${encodeURIComponent(sceneId)}/takes/${encodeURIComponent(takeId)}/audio${
      download ? "?download=1" : ""
    }`,

  generateImage: (
    id: string,
    payload: {
      title?: string;
      sceneText: string;
      direction: string;
      minSeconds: number;
      maxSeconds: number;
      readingWpm: number;
      vocalMode: VocalMode;
    },
  ) =>
    requestJson<{ scene: Scene; image: SceneImage; costEvent: CostEvent }>(
      `/api/scenes/${encodeURIComponent(id)}/image`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  deleteImageTake: (sceneId: string, imageId: string) =>
    requestJson<{ deleted: boolean; scene: Scene }>(
      `/api/scenes/${encodeURIComponent(sceneId)}/images/${encodeURIComponent(imageId)}`,
      { method: "DELETE" },
    ),

  deleteImage: (id: string) =>
    requestJson<{ deleted: boolean; scene: Scene }>(
      `/api/scenes/${encodeURIComponent(id)}/image`,
      { method: "DELETE" },
    ),

  imageTakeUrl: (sceneId: string, imageId: string, download = false) =>
    `/api/scenes/${encodeURIComponent(sceneId)}/images/${encodeURIComponent(imageId)}${
      download ? "?download=1" : ""
    }`,

  imageUrl: (sceneId: string, versionKey: string, download = false) =>
    `/api/scenes/${encodeURIComponent(sceneId)}/image?v=${encodeURIComponent(versionKey)}${
      download ? "&download=1" : ""
    }`,

  getPublicSharedTake: (sceneId: string, takeId: string) =>
    requestJson<{ share: PublicSharedTake }>(
      `/api/public/share/${encodeURIComponent(sceneId)}/${encodeURIComponent(takeId)}`,
    ),
};
