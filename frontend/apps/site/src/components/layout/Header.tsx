import { headerMenus } from '@/content/navigation';
import { site } from '@/content/site';

import { Icon } from '../icons';
import { HeaderClient, type ClientMenu } from './HeaderClient';

/** Server half of the header: resolves icons and URLs, then hands plain data to the client half. */
export function Header() {
  const menus: ClientMenu[] = headerMenus.map((menu) => ({
    label: menu.label,
    href: menu.href,
    aside: menu.aside,
    groups: menu.groups?.map((g) => ({
      heading: g.heading,
      links: g.links.map((l) => ({
        title: l.title,
        description: l.description,
        href: l.href,
        icon: <Icon name={l.icon} fontSize="small" />,
      })),
    })),
  }));
  return <HeaderClient menus={menus} loginUrl={site.loginUrl} signupUrl={site.signupUrl} />;
}
