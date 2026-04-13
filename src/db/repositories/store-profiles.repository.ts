import Database from 'better-sqlite3';

export type StoreProfileEntity = {
  id: number;
  user_id: number;
  contact_full_name: string | null;
  phone_primary: string | null;
  phone_secondary: string | null;
  store_name: string | null;
  store_type: string | null;
  city: string | null;
  delivery_comment: string | null;
  preferred_delivery_time: string | null;
  registration_complete: number;
  approval_status: string;
  created_at: string;
  updated_at: string;
};

export type StoreProfileUpsertData = {
  user_id: number;
  contact_full_name?: string | null;
  phone_primary?: string | null;
  phone_secondary?: string | null;
  store_name?: string | null;
  store_type?: string | null;
  city?: string | null;
  delivery_comment?: string | null;
  preferred_delivery_time?: string | null;
};

const SELECT_COLS = [
  'id', 'user_id', 'contact_full_name', 'phone_primary', 'phone_secondary',
  'store_name', 'store_type', 'city',
  'delivery_comment', 'preferred_delivery_time',
  'registration_complete', 'approval_status', 'created_at', 'updated_at',
].join(', ');

export class StoreProfilesRepository {
  constructor(private readonly db: Database.Database) {}

  findByUserId(userId: number): StoreProfileEntity | null {
    const row = this.db
      .prepare(`SELECT ${SELECT_COLS} FROM store_profiles WHERE user_id = ? LIMIT 1`)
      .get(userId) as StoreProfileEntity | undefined;
    return row ?? null;
  }

  findById(id: number): StoreProfileEntity | null {
    const row = this.db
      .prepare(`SELECT ${SELECT_COLS} FROM store_profiles WHERE id = ? LIMIT 1`)
      .get(id) as StoreProfileEntity | undefined;
    return row ?? null;
  }

  /**
   * Insert or update a store_profile for user_id.
   * Only the provided fields are applied; existing fields are preserved on conflict.
   */
  upsert(data: StoreProfileUpsertData): StoreProfileEntity {
    this.db
      .prepare(
        `INSERT INTO store_profiles (
           user_id, contact_full_name, phone_primary, phone_secondary,
           store_name, store_type, city,
           delivery_comment, preferred_delivery_time
         ) VALUES (
           @user_id, @contact_full_name, @phone_primary, @phone_secondary,
           @store_name, @store_type, @city,
           @delivery_comment, @preferred_delivery_time
         )
         ON CONFLICT(user_id) DO UPDATE SET
           contact_full_name       = COALESCE(excluded.contact_full_name,       contact_full_name),
           phone_primary           = COALESCE(excluded.phone_primary,           phone_primary),
           phone_secondary         = COALESCE(excluded.phone_secondary,         phone_secondary),
           store_name              = COALESCE(excluded.store_name,              store_name),
           store_type              = COALESCE(excluded.store_type,              store_type),
           city                    = COALESCE(excluded.city,                    city),
           delivery_comment        = COALESCE(excluded.delivery_comment,        delivery_comment),
           preferred_delivery_time = COALESCE(excluded.preferred_delivery_time, preferred_delivery_time),
           updated_at              = CURRENT_TIMESTAMP`,
      )
      .run({
        user_id: data.user_id,
        contact_full_name: data.contact_full_name ?? null,
        phone_primary: data.phone_primary ?? null,
        phone_secondary: data.phone_secondary ?? null,
        store_name: data.store_name ?? null,
        store_type: data.store_type ?? null,
        city: data.city ?? null,
        delivery_comment: data.delivery_comment ?? null,
        preferred_delivery_time: data.preferred_delivery_time ?? null,
      });

    const saved = this.findByUserId(data.user_id);
    if (!saved) throw new Error(`Failed to upsert store_profile for user_id=${data.user_id}`);
    return saved;
  }

  setComplete(id: number): void {
    this.db
      .prepare(
        'UPDATE store_profiles SET registration_complete = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      )
      .run(id);
  }
}
