// Types mirroring supabase/schema.sql. Keep in sync when the schema changes
// (or regenerate with `supabase gen types typescript`).

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type ContentFormat = 'markdown' | 'html';

export interface Database {
  public: {
    Tables: {
      decks: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          parent_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          name: string;
          parent_id?: string | null;
          created_at?: string;
        };
        Update: {
          name?: string;
          parent_id?: string | null;
        };
        Relationships: [];
      };
      cards: {
        Row: {
          id: string;
          user_id: string;
          deck_id: string;
          front: string;
          back: string;
          content_format: ContentFormat;
          tags: string[];
          status_level: string | null;
          status_score: number | null;
          top_streak: number;
          review_count: number;
          last_reviewed_at: string | null;
          note: string | null;
          anki_note_id: number | null;
          anki_card_ord: number | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string;
          deck_id: string;
          front?: string;
          back?: string;
          content_format?: ContentFormat;
          tags?: string[];
          status_level?: string | null;
          status_score?: number | null;
          top_streak?: number;
          review_count?: number;
          last_reviewed_at?: string | null;
          note?: string | null;
          anki_note_id?: number | null;
          anki_card_ord?: number | null;
          created_at?: string;
        };
        Update: {
          deck_id?: string;
          front?: string;
          back?: string;
          content_format?: ContentFormat;
          tags?: string[];
          status_level?: string | null;
          status_score?: number | null;
          top_streak?: number;
          note?: string | null;
        };
        Relationships: [];
      };
      reviews: {
        Row: {
          id: number;
          user_id: string;
          card_id: string;
          session_id: string | null;
          level_id: string;
          score: number;
          duration_ms: number | null;
          reviewed_at: string;
          prev_level_id: string | null;
          prev_score: number | null;
          prev_top_streak: number;
          prev_last_reviewed_at: string | null;
          client_id: string | null;
        };
        // Reviews are written through rate_card(); direct inserts are allowed
        // (e.g. for imports) but not the normal path.
        Insert: {
          user_id?: string;
          card_id: string;
          session_id?: string | null;
          level_id: string;
          score: number;
          duration_ms?: number | null;
          reviewed_at?: string;
          prev_level_id?: string | null;
          prev_score?: number | null;
          prev_top_streak?: number;
          prev_last_reviewed_at?: string | null;
          client_id?: string | null;
        };
        Update: Record<string, never>;
        Relationships: [];
      };
      study_sessions: {
        Row: {
          id: string;
          user_id: string;
          filter: Json;
          started_at: string;
          ended_at: string | null;
          card_count: number;
        };
        Insert: {
          id?: string;
          user_id?: string;
          filter?: Json;
          started_at?: string;
          ended_at?: string | null;
          card_count?: number;
        };
        Update: {
          filter?: Json;
          ended_at?: string | null;
          card_count?: number;
        };
        Relationships: [];
      };
      user_settings: {
        Row: {
          user_id: string;
          settings: Json;
          updated_at: string;
        };
        Insert: {
          user_id?: string;
          settings?: Json;
        };
        Update: {
          settings?: Json;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      rate_card: {
        Args: {
          p_card_id: string;
          p_level_id: string;
          p_score: number;
          p_duration_ms?: number | null;
          p_session_id?: string | null;
          p_is_top?: boolean | null;
          p_reviewed_at?: string | null;
          p_client_id?: string | null;
        };
        Returns: Json;
      };
      undo_review: {
        Args: { p_review_id: number };
        Returns: Json;
      };
      card_status_counts: {
        Args: { p_mastered_streak?: number };
        Returns: StatusCountRow[];
      };
      review_daily_stats: {
        Args: { p_since: string; p_tz?: string };
        Returns: DailyStatsRow[];
      };
      card_tags: {
        Args: Record<string, never>;
        Returns: TagCountRow[];
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

export interface StatusCountRow {
  deck_id: string;
  status_level: string | null;
  mastered: boolean;
  card_count: number;
}

export interface DailyStatsRow {
  day: string;
  review_count: number;
  card_count: number;
  duration_ms: number;
  improved: number;
  worsened: number;
  first_time: number;
}

export interface TagCountRow {
  tag: string;
  card_count: number;
}

type PublicTables = Database['public']['Tables'];
export type TableRow<T extends keyof PublicTables> = PublicTables[T]['Row'];
export type TableInsert<T extends keyof PublicTables> = PublicTables[T]['Insert'];
export type TableUpdate<T extends keyof PublicTables> = PublicTables[T]['Update'];

export type Deck = TableRow<'decks'>;
export type Card = TableRow<'cards'>;
export type Review = TableRow<'reviews'>;
export type StudySession = TableRow<'study_sessions'>;
