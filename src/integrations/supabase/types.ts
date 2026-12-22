export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      account_strikes: {
        Row: {
          created_at: string | null
          id: string
          post_id: string | null
          reason: string
          strike_level: number | null
          user_id: string | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          post_id?: string | null
          reason: string
          strike_level?: number | null
          user_id?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          post_id?: string | null
          reason?: string
          strike_level?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "account_strikes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_studio_history: {
        Row: {
          created_at: string
          id: string
          mode: string
          prompt: string
          result_preview: string | null
 ¶»§q«^