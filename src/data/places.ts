/**
 * Photos of the real places the maps are named after, for the map cards (src/assets/places, 800×500).
 * Found on Flickr under licences that allow use in a game; the information page names every author,
 * as the licences ask.
 */
import type { ThemeId } from '../game/types';

export type PlaceId = ThemeId | 'arena';

export interface Place {
  photo: string;
  /** what the photo shows, who took it, where it was published and under which licence */
  title: string;
  author: string;
  link: string;
  licence: 'CC BY 2.0' | 'Public Domain Mark 1.0';
}

export const LICENCE_LINKS: Record<Place['licence'], string> = {
  'CC BY 2.0': 'https://creativecommons.org/licenses/by/2.0/',
  'Public Domain Mark 1.0': 'https://creativecommons.org/publicdomain/mark/1.0/',
};

const flickr = (id: string) => `https://www.flickr.com/photos/${id}`;

export const PLACES: Record<PlaceId, Place> = {
  tashkent: {
    photo: new URL('../assets/places/tashkent.webp', import.meta.url).href,
    title: 'Tashkent, Uzbekistan',
    author: 'travelourplanet.com',
    link: flickr('63503049@N03/6136429521'),
    licence: 'CC BY 2.0',
  },
  tokyo: {
    photo: new URL('../assets/places/tokyo.webp', import.meta.url).href,
    title: 'Shinjuku Streets',
    author: 'Marco Togni',
    link: flickr('57723154@N08/6834786585'),
    licence: 'CC BY 2.0',
  },
  nature: {
    photo: new URL('../assets/places/nature.webp', import.meta.url).href,
    title: 'Just Patagonia',
    author: 'Doug Scortegagna',
    link: flickr('56551021@N06/16560001895'),
    licence: 'CC BY 2.0',
  },
  miami: {
    photo: new URL('../assets/places/miami.webp', import.meta.url).href,
    title: 'Miami Beach Night Scene',
    author: 'Thank You (25 Millions ) views',
    link: flickr('34128007@N04/54034078635'),
    licence: 'CC BY 2.0',
  },
  dubai: {
    photo: new URL('../assets/places/dubai.webp', import.meta.url).href,
    title: 'Dawn in Dubai',
    author: 'Francisco Anzola',
    link: flickr('10345599@N03/12627606765'),
    licence: 'CC BY 2.0',
  },
  alpine: {
    photo: new URL('../assets/places/alpine.webp', import.meta.url).href,
    title: 'Matterhorn Switzerland',
    author: 'Transformer18',
    link: flickr('71267357@N06/14258699540'),
    licence: 'CC BY 2.0',
  },
  la: {
    photo: new URL('../assets/places/la.webp', import.meta.url).href,
    title: 'Los Angeles Skyline Palm Trees Sunset 2019',
    author: 'Anthony Quintano',
    link: flickr('22882274@N04/48700572846'),
    licence: 'CC BY 2.0',
  },
  desert: {
    photo: new URL('../assets/places/desert.webp', import.meta.url).href,
    title: 'Monument Valley Road',
    author: 'Omar.Bariffi',
    link: flickr('31713068@N08/8054891205'),
    licence: 'CC BY 2.0',
  },
  forest: {
    photo: new URL('../assets/places/forest.webp', import.meta.url).href,
    title: 'Winter is ending',
    author: 'Michal Ritter',
    link: flickr('155726022@N04/52701622932'),
    licence: 'CC BY 2.0',
  },
  coast: {
    photo: new URL('../assets/places/coast.webp', import.meta.url).href,
    title: 'Yaquina Head Lighthouse, Newport, Oregon',
    author: 'Bonnie Moreland',
    link: flickr('66741228@N05/48638250232'),
    licence: 'Public Domain Mark 1.0',
  },
  industrial: {
    photo: new URL('../assets/places/industrial.webp', import.meta.url).href,
    title: 'Eight Red Steel Cranes',
    author: 'Homedust (homedust.com)',
    link: flickr('159630537@N08/42900780382'),
    licence: 'CC BY 2.0',
  },
  snowcity: {
    photo: new URL('../assets/places/snowcity.webp', import.meta.url).href,
    title: 'Christmas market in Stockholm Old Town',
    author: 'Michael Cavén',
    link: flickr('29241649@N02/4206886224'),
    licence: 'CC BY 2.0',
  },
  arena: {
    photo: new URL('../assets/places/arena.webp', import.meta.url).href,
    title: 'Bristol Motor Speedway - In the Dark of Night',
    author: 'raniel diaz',
    link: flickr('9743187@N05/9611864890'),
    licence: 'CC BY 2.0',
  },
};
