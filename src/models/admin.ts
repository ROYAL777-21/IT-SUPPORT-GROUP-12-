/** `staff/{uid}` — written only by an admin; presence of the doc grants support. */
export interface StaffEntry {
  uid: string;
  email: string;
  displayName: string;
  grantedBy: string;
  grantedAt: number;
}

/** A person from the `users` collection, as the admin screens see them. */
export interface DirectoryUser {
  uid: string;
  email: string;
  displayName: string;
  studentNumber?: string;
  isStaff: boolean;
}

/** `config/roster` — the switch and the bookkeeping for registration checks. */
export interface RosterConfig {
  enforced: boolean;
  count: number;
  importedAt: number | null;
}

export type RegistrationStatus = 'active' | 'inactive' | 'unknown';
