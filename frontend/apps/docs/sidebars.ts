import type { SidebarsConfig } from '@docusaurus/plugin-content-docs';

// Phase 6 adds the generated OpenAPI reference (docusaurus-plugin-openapi-docs) and the full guides.
const sidebars: SidebarsConfig = {
  docs: ['intro', 'playback-flow', 'player-sdk'],
};

export default sidebars;
