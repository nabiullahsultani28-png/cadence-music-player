import type { ComponentProps } from 'react';
import type Ionicons from '@expo/vector-icons/Ionicons';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

export interface NavItem {
  /** expo-router route name inside the (tabs) group. */
  name: string;
  label: string;
  icon: IoniconName;
  iconActive: IoniconName;
}

/** Single source for tab/sidebar destinations — both shells render from this. */
export const NAV_ITEMS: NavItem[] = [
  { name: 'index', label: 'Home', icon: 'home-outline', iconActive: 'home' },
  { name: 'search', label: 'Search', icon: 'search-outline', iconActive: 'search' },
  {
    name: 'downloads',
    label: 'Downloads',
    icon: 'arrow-down-circle-outline',
    iconActive: 'arrow-down-circle',
  },
  { name: 'playlists', label: 'Playlists', icon: 'list-outline', iconActive: 'list' },
  { name: 'settings', label: 'Settings', icon: 'settings-outline', iconActive: 'settings' },
];
