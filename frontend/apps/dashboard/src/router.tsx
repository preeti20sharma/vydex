import { createBrowserRouter, type RouteObject } from 'react-router';

import { RequireAuth, GuestOnly } from './app/RequireAuth';
import { Shell } from './app/Shell';
import { AuthLayout } from './auth/AuthLayout';
import { CallbackPage } from './auth/CallbackPage';
import { ForgotPasswordPage } from './auth/ForgotPasswordPage';
import { InvitePage } from './auth/InvitePage';
import { LoginPage } from './auth/LoginPage';
import { ResetPasswordPage } from './auth/ResetPasswordPage';
import { SignupPage } from './auth/SignupPage';
import { TwoFactorPage } from './auth/TwoFactorPage';
import { VerifyEmailPage } from './auth/VerifyEmailPage';
import { OverviewPage } from './pages/OverviewPage';
import { NotFoundPage, PlaceholderPage } from './pages/PlaceholderPage';
import { SettingsPage } from './pages/SettingsPage';
import { TeamPage } from './pages/TeamPage';

/** Pages that later phases build; each links here from the sidebar already. */
const LATER: { path: string; title: string; description: string }[] = [
  {
    path: 'integrations',
    title: 'Integrations',
    description: 'WordPress, Moodle and LMS setup guides.',
  },
];

export const routes: RouteObject[] = [
  {
    path: '/auth',
    element: <AuthLayout />,
    children: [
      {
        element: <GuestOnly />,
        children: [
          { path: 'login', element: <LoginPage /> },
          { path: 'signup', element: <SignupPage /> },
        ],
      },
      { path: 'forgot-password', element: <ForgotPasswordPage /> },
      { path: 'reset-password/:key', element: <ResetPasswordPage /> },
      { path: 'verify-email', element: <VerifyEmailPage /> },
      { path: '2fa', element: <TwoFactorPage /> },
      { path: 'callback', element: <CallbackPage /> },
    ],
  },
  {
    path: '/invite/:token',
    element: <AuthLayout />,
    children: [{ index: true, element: <InvitePage /> }],
  },
  {
    path: '/',
    element: <RequireAuth />,
    children: [
      {
        element: <Shell />,
        children: [
          { index: true, element: <OverviewPage /> },
          {
            // The library pulls in the data grid; load it with the page.
            path: 'videos',
            lazy: async () => ({
              Component: (await import('./pages/videos/VideosPage')).VideosPage,
            }),
          },
          {
            path: 'videos/:id/embed',
            lazy: async () => ({
              Component: (await import('./pages/videos/EmbedPage')).EmbedPage,
            }),
          },
          {
            path: 'player-studio',
            lazy: async () => ({
              Component: (await import('./pages/PlayerStudioPage')).PlayerStudioPage,
            }),
          },
          {
            path: 'developers',
            lazy: async () => ({
              Component: (await import('./pages/DevelopersPage')).DevelopersPage,
            }),
          },
          {
            // Charts and tables load with the pages that use them.
            path: 'analytics',
            lazy: async () => ({
              Component: (await import('./pages/analytics/AnalyticsPage')).AnalyticsPage,
            }),
          },
          {
            path: 'piracy',
            lazy: async () => ({
              Component: (await import('./pages/piracy/PiracyPage')).PiracyPage,
            }),
          },
          {
            path: 'security',
            lazy: async () => ({
              Component: (await import('./pages/security/SecurityPage')).SecurityPage,
            }),
          },
          {
            path: 'live',
            lazy: async () => ({
              Component: (await import('./pages/live/LivePage')).LivePage,
            }),
          },
          {
            path: 'live/:id',
            lazy: async () => ({
              Component: (await import('./pages/live/StreamDetailPage')).StreamDetailPage,
            }),
          },
          {
            path: 'billing',
            lazy: async () => ({
              Component: (await import('./pages/billing/BillingPage')).BillingPage,
            }),
          },
          {
            path: 'support',
            lazy: async () => ({
              Component: (await import('./pages/support/SupportPage')).SupportPage,
            }),
          },
          { path: 'team', element: <TeamPage /> },
          { path: 'settings', element: <SettingsPage /> },
          ...LATER.map((p) => ({
            path: p.path,
            element: <PlaceholderPage title={p.title} description={p.description} />,
          })),
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

export function createRouter() {
  return createBrowserRouter(routes, { basename: '/app' });
}
