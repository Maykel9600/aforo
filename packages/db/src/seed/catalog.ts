import type { ArrangementKey } from './layouts.js';

export const EQUIPMENT = [
  ['screen', 'Pantalla 4K'],
  ['projector', 'Proyector'],
  ['whiteboard', 'Pizarra'],
  ['videoconference', 'Videoconferencia'],
  ['sound', 'Equipo de sonido'],
  ['accessible', 'Acceso sin escalones'],
  ['daylight', 'Luz natural'],
] as const;
export type EquipmentCode = (typeof EQUIPMENT)[number][0];

interface SpaceSeed {
  slug: string;
  name: string;
  description: string;
  capacity: number;
  size: [width: number, depth: number];
  minutes: [min: number, max: number];
  buffer: number;
  freeCancellationHours: number;
  arrangements: ArrangementKey[];
  equipment: EquipmentCode[];
}
interface VenueSeed {
  slug: string;
  name: string;
  city: string;
  address: string;
  timezone: string;
  weekdays: number[];
  hours: [open: number, close: number];
  spaces: SpaceSeed[];
}

export const VENUES: VenueSeed[] = [
  {
    slug: 'madrid-imprenta',
    name: 'La Imprenta',
    city: 'Madrid',
    address: 'Dirección de ejemplo 12, Madrid',
    timezone: 'Europe/Madrid',
    weekdays: [1, 2, 3, 4, 5],
    hours: [8, 21],
    spaces: [
      {
        slug: 'tipos',
        name: 'Sala Tipos',
        description: 'Reuniones de equipo junto al patio.',
        capacity: 8,
        size: [5.5, 4],
        minutes: [30, 240],
        buffer: 15,
        freeCancellationHours: 24,
        arrangements: ['meeting'],
        equipment: ['screen', 'whiteboard', 'videoconference', 'accessible'],
      },
      {
        slug: 'linotipia',
        name: 'Sala Linotipia',
        description: 'Sala pequeña para entrevistas y llamadas.',
        capacity: 4,
        size: [3.5, 3.2],
        minutes: [30, 120],
        buffer: 10,
        freeCancellationHours: 4,
        arrangements: ['meeting'],
        equipment: ['screen', 'accessible'],
      },
      {
        slug: 'rotativa',
        name: 'Auditorio Rotativa',
        description: 'Nave diáfana para talleres y presentaciones.',
        capacity: 60,
        size: [12, 10],
        minutes: [60, 480],
        buffer: 45,
        freeCancellationHours: 72,
        arrangements: ['theatre', 'classroom'],
        equipment: ['projector', 'sound', 'accessible'],
      },
    ],
  },
  {
    slug: 'barcelona-telar',
    name: 'El Telar',
    city: 'Barcelona',
    address: 'Dirección de ejemplo 40, Barcelona',
    timezone: 'Europe/Madrid',
    weekdays: [1, 2, 3, 4, 5, 6],
    hours: [9, 20],
    spaces: [
      {
        slug: 'urdimbre',
        name: 'Sala Urdimbre',
        description: 'Mesa larga y luz natural todo el día.',
        capacity: 12,
        size: [7, 4.5],
        minutes: [60, 240],
        buffer: 15,
        freeCancellationHours: 24,
        arrangements: ['meeting', 'classroom'],
        equipment: ['screen', 'whiteboard', 'daylight', 'accessible'],
      },
      {
        slug: 'lanzadera',
        name: 'Aula Lanzadera',
        description: 'Aula para formación en grupos medianos.',
        capacity: 24,
        size: [9, 7],
        minutes: [60, 480],
        buffer: 30,
        freeCancellationHours: 48,
        arrangements: ['classroom', 'theatre'],
        equipment: ['projector', 'whiteboard', 'daylight'],
      },
    ],
  },
  {
    slug: 'las-palmas-muelle',
    name: 'El Muelle',
    city: 'Las Palmas de Gran Canaria',
    address: 'Dirección de ejemplo 7, Las Palmas de Gran Canaria',
    timezone: 'Atlantic/Canary',
    weekdays: [1, 2, 3, 4, 5],
    hours: [8, 19],
    spaces: [
      {
        slug: 'bitacora',
        name: 'Sala Bitácora',
        description: 'Reuniones con vistas al puerto.',
        capacity: 10,
        size: [6, 4.5],
        minutes: [30, 240],
        buffer: 15,
        freeCancellationHours: 24,
        arrangements: ['meeting'],
        equipment: ['screen', 'videoconference', 'daylight'],
      },
      {
        slug: 'cubierta',
        name: 'Sala Cubierta',
        description: 'Espacio versátil para charlas y cursos.',
        capacity: 30,
        size: [9, 8],
        minutes: [60, 480],
        buffer: 30,
        freeCancellationHours: 48,
        arrangements: ['theatre', 'classroom'],
        equipment: ['projector', 'sound', 'daylight', 'accessible'],
      },
    ],
  },
];

export const EVENTS = [
  {
    venue: 'madrid-imprenta',
    space: 'rotativa',
    day: 2,
    hour: 10,
    hours: 3,
    capacity: 20,
    seats: 20,
    title: 'Taller de cerámica',
    description: 'Primeras piezas a mano, con material incluido.',
  },
  {
    venue: 'barcelona-telar',
    space: 'lanzadera',
    day: 3,
    hour: 17,
    hours: 2,
    capacity: 16,
    seats: 11,
    title: 'Introducción a la fotografía',
    description: 'Luz, encuadre y práctica en grupo.',
  },
  {
    venue: 'las-palmas-muelle',
    space: 'cubierta',
    day: 4,
    hour: 12,
    hours: 2,
    capacity: 25,
    seats: 6,
    title: 'Charla: ciudades y mar',
    description: 'Coloquio abierto sobre urbanismo costero.',
  },
] as const;

export const PEOPLE = [
  'Lucía Ferrer',
  'Mateo Soler',
  'Nora Vidal',
  'Hugo Prieto',
  'Irene Campos',
  'Leo Marín',
  'Alba Rivas',
  'Bruno Cano',
  'Carla Méndez',
  'Diego Luna',
  'Elsa Pardo',
  'Félix Rojo',
  'Gala Nieto',
  'Iván Costa',
  'Julia Ramos',
  'Karim Haddad',
  'Lara Gil',
  'Marc Puig',
  'Nadia Benali',
  'Óscar Vega',
  'Paula Sanz',
  'Rubén Otero',
  'Sara Molina',
  'Tomás Rey',
] as const;
