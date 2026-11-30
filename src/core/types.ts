interface SyncFields {
  id: string;
  createdAt: string;
  updatedAt: string;
  deviceId: string;
}

/**
 * One photo a master list asks for. A cell "EPSON > Loader Robot" gives path ["EPSON"] and
 * name "Loader Robot"; a cell without ">" has an empty path. The name may hold {fixture}.
 * "CCTV {3}" asks for three photos of CCTV.
 */
export interface ListShot {
  path: string[];
  name: string;
  /** Photos this name needs, when more than one. */
  count?: number;
}

/** One column of the master sheet: the column heading is the main folder in the zip. */
export interface ListFolder {
  name: string;
  shots: ListShot[];
}

/** A machine's master list, read from one sheet of the uploaded Excel. The sheet name is the machine name. */
export interface MasterList extends SyncFields {
  machine: string;
  folders: ListFolder[];
  /** The Excel file it came from, shown in Settings. */
  source: string;
}

/**
 * How a photo sits in its landscape 16:9 frame: turned clockwise in quarter turns, filling the
 * frame (cropped, `x`/`y` from -1 to 1 choose which part shows) or fitting whole inside it.
 */
export interface PhotoEdit {
  rotate: 0 | 90 | 180 | 270;
  fit: 'fill' | 'fit';
  x: number;
  y: number;
}

export interface EvidencePhoto {
  id: string;
  takenAt: string;
  bytes: number;
  /** FT number of the fixture in this photo, for names with {fixture}. */
  ft?: string;
  /** Rotation and framing chosen on the check screen. The original is kept until export, so it can change. */
  edit?: PhotoEdit;
  /** Saved as taken, but the finished photo is still being made from the original. */
  pending?: boolean;
}

/**
 * One photo name from the list (or added on site when `extra`). Its photos are saved as
 * "<name>.jpg", or "<name> (1).jpg", "<name> (2).jpg" when there is more than one.
 */
export interface EvidenceItem {
  id: string;
  path: string[];
  /** As written in the list; {fixture} is filled in from each photo's FT number. */
  name: string;
  extra: boolean;
  na: boolean;
  photos: EvidencePhoto[];
  /** Photos this name needs, from "{3}" in the list. One when not set. */
  need?: number;
}

export interface EvidenceFolder {
  id: string;
  name: string;
  items: EvidenceItem[];
}

/** Photo evidence for one machine, copied from its master list when started. */
export interface EvidenceSet extends SyncFields {
  /** The master list (sheet) name, e.g. SSDLV. */
  machine: string;
  /** This machine's number, e.g. SSDLV133. Also the zip name. */
  number: string;
  engineer: string;
  exportedAt: string | null;
  folders: EvidenceFolder[];
  /** listHash of a newer master list the engineer chose not to apply. */
  dismissedList?: string;
  /** Reference photos to show: 'auto' (the saved set, then the latest machine of the type), 'none', or another machine's id. */
  refSource?: string;
  /** Checklist items ticked for this machine: item key (see itemKeys) → when it was ticked. */
  checks?: Record<string, string>;
}

/** The team master list as published to Cloudflare from someone's PC. */
export interface TeamMaster {
  version: string;
  publishedAt: string;
  publishedBy: string;
  source: string;
  lists: { machine: string; folders: ListFolder[] }[];
}

export type TeamInfo = Omit<TeamMaster, 'lists'>;

export type ThemeChoice = 'system' | 'light' | 'dark';

export interface Settings {
  engineerName: string;
  splitMB: number;
  theme: ThemeChoice;
  deviceId: string;
  /** Show the reference photo before the camera opens, when there is one. */
  refPeek: boolean;
}

export interface StoredPhoto {
  full: Blob;
  thumb: Blob;
}
