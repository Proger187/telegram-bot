import Database from 'better-sqlite3';

export type StoreAddressEntity = {
  id: number;
  store_profile_id: number;
  address: string;
  is_default: number;
  comment: string | null;
};

export class StoreAddressesRepository {
  constructor(private readonly db: Database.Database) {}

  listByProfile(profileId: number): StoreAddressEntity[] {
    return this.db
      .prepare(
        'SELECT id, store_profile_id, address, is_default, comment FROM store_addresses WHERE store_profile_id = ? ORDER BY is_default DESC, id ASC',
      )
      .all(profileId) as StoreAddressEntity[];
  }

  addAddress(
    profileId: number,
    address: string,
    comment: string | null,
    isDefault: boolean,
  ): StoreAddressEntity {
    if (isDefault) {
      // Clear existing default before setting new one
      this.db
        .prepare('UPDATE store_addresses SET is_default = 0 WHERE store_profile_id = ?')
        .run(profileId);
    }

    const result = this.db
      .prepare(
        `INSERT INTO store_addresses (store_profile_id, address, comment, is_default)
         VALUES (?, ?, ?, ?)`,
      )
      .run(profileId, address, comment ?? null, isDefault ? 1 : 0);

    const row = this.db
      .prepare('SELECT id, store_profile_id, address, is_default, comment FROM store_addresses WHERE id = ?')
      .get(result.lastInsertRowid) as StoreAddressEntity;
    return row;
  }

  setDefault(addressId: number, profileId: number): void {
    this.db
      .prepare('UPDATE store_addresses SET is_default = 0 WHERE store_profile_id = ?')
      .run(profileId);
    this.db
      .prepare('UPDATE store_addresses SET is_default = 1 WHERE id = ? AND store_profile_id = ?')
      .run(addressId, profileId);
  }
}
