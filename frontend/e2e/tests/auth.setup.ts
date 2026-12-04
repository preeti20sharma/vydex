import { test as setup } from '@playwright/test';

import { signIn } from '../support/dashboard';
import { DEMO_OWNER, OWNER_STATE } from '../support/env';

/** Sign the demo owner in once; dashboard specs reuse the session (`storageState`). */
setup('sign in as the demo owner', async ({ page }) => {
  await signIn(page, DEMO_OWNER);
  await page.context().storageState({ path: OWNER_STATE });
});
