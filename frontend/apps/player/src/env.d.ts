/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The API that starts playback sessions, e.g. https://api.example.com */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
