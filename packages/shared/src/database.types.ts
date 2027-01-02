export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      admin_audit_log: {
        Row: {
          action: string
          admin_id: string
          at: string
          details: Json
          id: number
          target_user_id: string | null
        }
        Insert: {
          action: string
          admin_id: string
          at?: string
          details?: Json
          id?: never
          target_user_id?: string | null
        }
        Update: {
          action?: string
          admin_id?: string
          at?: string
          details?: Json
          id?: never
          target_user_id?: string | null
        }
        Relationships: []
      }
      admin_mfa_attempts: {
        Row: {
          failed_attempts: number
          locked_until: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          failed_attempts?: number
          locked_until?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          failed_attempts?: number
          locked_until?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      admin_secure_sessions: {
        Row: {
          code_at: string
          created_at: string
          expires_at: string
          session_id: string
          user_id: string
        }
        Insert: {
          code_at?: string
          created_at?: string
          expires_at?: string
          session_id: string
          user_id: string
        }
        Update: {
          code_at?: string
          created_at?: string
          expires_at?: string
          session_id?: string
          user_id?: string
        }
        Relationships: []
      }
      admin_users: {
        Row: {
          created_at: string
          created_by: string | null
          role: Database["public"]["Enums"]["admin_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          role: Database["public"]["Enums"]["admin_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          role?: Database["public"]["Enums"]["admin_role"]
          user_id?: string
        }
        Relationships: []
      }
      agreement_versions: {
        Row: {
          added_at: string
          kind: string
          version: string
        }
        Insert: {
          added_at?: string
          kind: string
          version: string
        }
        Update: {
          added_at?: string
          kind?: string
          version?: string
        }
        Relationships: []
      }
      app_config: {
        Row: {
          admin_db_two_step: boolean
          amrap_enabled: boolean
          android_latest_build: number | null
          android_min_build: number | null
          android_update_url: string | null
          assistant_chat_days: number
          billing_cancel_enabled: boolean
          billing_checkout_enabled: boolean
          billing_emails_enabled: boolean
          billing_enabled: boolean
          billing_enforced: boolean
          billing_event_cleanup_enabled: boolean
          billing_invoices_live: boolean
          billing_lock_min_build: number | null
          billing_usd_checkout: boolean
          coach_db_two_step: boolean
          community_recipes_min_build: number | null
          id: boolean
          ios_latest_build: number
          ios_min_build: number
          ios_update_url: string
          join_consent_enabled: boolean
          new_stickers_min_build: number | null
          one_sticker_from: string | null
          one_sticker_min_build: number | null
          referrals_enabled: boolean
          sticker_set2_min_build: number | null
          supplier_state_code: string | null
          updated_at: string
        }
        Insert: {
          admin_db_two_step?: boolean
          amrap_enabled?: boolean
          android_latest_build?: number | null
          android_min_build?: number | null
          android_update_url?: string | null
          assistant_chat_days?: number
          billing_cancel_enabled?: boolean
          billing_checkout_enabled?: boolean
          billing_emails_enabled?: boolean
          billing_enabled?: boolean
          billing_enforced?: boolean
          billing_event_cleanup_enabled?: boolean
          billing_invoices_live?: boolean
          billing_lock_min_build?: number | null
          billing_usd_checkout?: boolean
          coach_db_two_step?: boolean
          community_recipes_min_build?: number | null
          id?: boolean
          ios_latest_build?: number
          ios_min_build?: number
          ios_update_url?: string
          join_consent_enabled?: boolean
          new_stickers_min_build?: number | null
          one_sticker_from?: string | null
          one_sticker_min_build?: number | null
          referrals_enabled?: boolean
          sticker_set2_min_build?: number | null
          supplier_state_code?: string | null
          updated_at?: string
        }
        Update: {
          admin_db_two_step?: boolean
          amrap_enabled?: boolean
          android_latest_build?: number | null
          android_min_build?: number | null
          android_update_url?: string | null
          assistant_chat_days?: number
          billing_cancel_enabled?: boolean
          billing_checkout_enabled?: boolean
          billing_emails_enabled?: boolean
          billing_enabled?: boolean
          billing_enforced?: boolean
          billing_event_cleanup_enabled?: boolean
          billing_invoices_live?: boolean
          billing_lock_min_build?: number | null
          billing_usd_checkout?: boolean
          coach_db_two_step?: boolean
          community_recipes_min_build?: number | null
          id?: boolean
          ios_latest_build?: number
          ios_min_build?: number
          ios_update_url?: string
          join_consent_enabled?: boolean
          new_stickers_min_build?: number | null
          one_sticker_from?: string | null
          one_sticker_min_build?: number | null
          referrals_enabled?: boolean
          sticker_set2_min_build?: number | null
          supplier_state_code?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      assessment_checkpoint_results: {
        Row: {
          checkpoint_id: string
          severity: string
          side: string
          test_id: string
          workspace_id: string
        }
        Insert: {
          checkpoint_id: string
          severity: string
          side: string
          test_id: string
          workspace_id: string
        }
        Update: {
          checkpoint_id?: string
          severity?: string
          side?: string
          test_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assessment_checkpoint_results_test_id_workspace_id_fkey"
            columns: ["test_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "assessment_tests"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      assessment_checks: {
        Row: {
          assessment_id: string
          check_id: string
          workspace_id: string
        }
        Insert: {
          assessment_id: string
          check_id: string
          workspace_id: string
        }
        Update: {
          assessment_id?: string
          check_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assessment_checks_assessment_id_workspace_id_fkey"
            columns: ["assessment_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "assessments"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      assessment_cycles: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          id: string
          number: number
          workspace_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          number: number
          workspace_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          number?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assessment_cycles_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      assessment_exercise_picks: {
        Row: {
          assessment_id: string
          by_coach: boolean
          exercise_id: string
          muscle_id: string
          position: number
          status: string
          workspace_id: string
        }
        Insert: {
          assessment_id: string
          by_coach?: boolean
          exercise_id: string
          muscle_id: string
          position: number
          status: string
          workspace_id: string
        }
        Update: {
          assessment_id?: string
          by_coach?: boolean
          exercise_id?: string
          muscle_id?: string
          position?: number
          status?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assessment_exercise_picks_assessment_id_workspace_id_fkey"
            columns: ["assessment_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "assessments"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "assessment_exercise_picks_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      assessment_measure_results: {
        Row: {
          higher_is_better: boolean
          measure_id: string
          side: string
          test_id: string
          unit: string
          value: number
          workspace_id: string
        }
        Insert: {
          higher_is_better: boolean
          measure_id: string
          side: string
          test_id: string
          unit: string
          value: number
          workspace_id: string
        }
        Update: {
          higher_is_better?: boolean
          measure_id?: string
          side?: string
          test_id?: string
          unit?: string
          value?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assessment_measure_results_test_id_workspace_id_fkey"
            columns: ["test_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "assessment_tests"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      assessment_muscle_marks: {
        Row: {
          assessment_id: string
          muscle_id: string
          review: string
          side: string
          sources: string[]
          status: string
          workspace_id: string
        }
        Insert: {
          assessment_id: string
          muscle_id: string
          review: string
          side: string
          sources?: string[]
          status: string
          workspace_id: string
        }
        Update: {
          assessment_id?: string
          muscle_id?: string
          review?: string
          side?: string
          sources?: string[]
          status?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assessment_muscle_marks_assessment_id_workspace_id_fkey"
            columns: ["assessment_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "assessments"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      assessment_templates: {
        Row: {
          created_at: string
          id: string
          name: string
          test_keys: string[]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          test_keys: string[]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          test_keys?: string[]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assessment_templates_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      assessment_test_definitions: {
        Row: {
          created_at: string
          definition: Json
          id: string
          kind: string
          name: string
          retired_at: string | null
          test_key: string
          version: number
          workspace_id: string | null
        }
        Insert: {
          created_at?: string
          definition: Json
          id?: string
          kind: string
          name: string
          retired_at?: string | null
          test_key: string
          version: number
          workspace_id?: string | null
        }
        Update: {
          created_at?: string
          definition?: Json
          id?: string
          kind?: string
          name?: string
          retired_at?: string | null
          test_key?: string
          version?: number
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assessment_test_definitions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      assessment_tests: {
        Row: {
          assessment_id: string
          definition: Json
          definition_id: string | null
          definition_version: number
          discomfort_left: boolean
          discomfort_right: boolean
          follow_ups: Json
          id: string
          note: string
          position: number
          revision: number
          score: number | null
          status: string
          test_key: string
          type_done: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          assessment_id: string
          definition: Json
          definition_id?: string | null
          definition_version: number
          discomfort_left?: boolean
          discomfort_right?: boolean
          follow_ups?: Json
          id?: string
          note?: string
          position: number
          revision?: number
          score?: number | null
          status?: string
          test_key: string
          type_done?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          assessment_id?: string
          definition?: Json
          definition_id?: string | null
          definition_version?: number
          discomfort_left?: boolean
          discomfort_right?: boolean
          follow_ups?: Json
          id?: string
          note?: string
          position?: number
          revision?: number
          score?: number | null
          status?: string
          test_key?: string
          type_done?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assessment_tests_assessment_id_workspace_id_fkey"
            columns: ["assessment_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "assessments"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "assessment_tests_definition_id_fkey"
            columns: ["definition_id"]
            isOneToOne: false
            referencedRelation: "assessment_test_definitions"
            referencedColumns: ["id"]
          },
        ]
      }
      assessments: {
        Row: {
          assessed_on: string
          attach_made_cycle: boolean
          attached_at: string | null
          client_id: string | null
          coach_id: string | null
          created_at: string
          cycle_id: string | null
          finished_at: string | null
          foot_arch_left: string | null
          foot_arch_right: string | null
          id: string
          in_person: boolean
          note: string
          pending_invite_id: string | null
          person_name: string | null
          picks_saved_at: string | null
          score: number | null
          slot: string
          status: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          assessed_on: string
          attach_made_cycle?: boolean
          attached_at?: string | null
          client_id?: string | null
          coach_id?: string | null
          created_at?: string
          cycle_id?: string | null
          finished_at?: string | null
          foot_arch_left?: string | null
          foot_arch_right?: string | null
          id?: string
          in_person?: boolean
          note?: string
          pending_invite_id?: string | null
          person_name?: string | null
          picks_saved_at?: string | null
          score?: number | null
          slot: string
          status?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          assessed_on?: string
          attach_made_cycle?: boolean
          attached_at?: string | null
          client_id?: string | null
          coach_id?: string | null
          created_at?: string
          cycle_id?: string | null
          finished_at?: string | null
          foot_arch_left?: string | null
          foot_arch_right?: string | null
          id?: string
          in_person?: boolean
          note?: string
          pending_invite_id?: string | null
          person_name?: string | null
          picks_saved_at?: string | null
          score?: number | null
          slot?: string
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assessments_cycle_id_workspace_id_client_id_fkey"
            columns: ["cycle_id", "workspace_id", "client_id"]
            isOneToOne: false
            referencedRelation: "assessment_cycles"
            referencedColumns: ["id", "workspace_id", "client_id"]
          },
          {
            foreignKeyName: "assessments_pending_invite_id_fkey"
            columns: ["pending_invite_id"]
            isOneToOne: false
            referencedRelation: "client_invites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assessments_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_access: {
        Row: {
          added_at: string
          added_by: string | null
          coach_id: string
          workspace_id: string
        }
        Insert: {
          added_at?: string
          added_by?: string | null
          coach_id: string
          workspace_id: string
        }
        Update: {
          added_at?: string
          added_by?: string | null
          coach_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_access_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_call_log: {
        Row: {
          at: string
          cache_read_tokens: number
          cache_write_tokens: number
          call_no: number
          id: number
          input_tokens: number
          micro_usd: number
          output_tokens: number
          question_id: string | null
          stop: string
        }
        Insert: {
          at?: string
          cache_read_tokens: number
          cache_write_tokens: number
          call_no: number
          id?: never
          input_tokens: number
          micro_usd: number
          output_tokens: number
          question_id?: string | null
          stop: string
        }
        Update: {
          at?: string
          cache_read_tokens?: number
          cache_write_tokens?: number
          call_no?: number
          id?: never
          input_tokens?: number
          micro_usd?: number
          output_tokens?: number
          question_id?: string | null
          stop?: string
        }
        Relationships: []
      }
      assistant_calls: {
        Row: {
          coach_id: string
          id: string
          reserved_micro_usd: number
          started_at: string
          workspace_id: string
        }
        Insert: {
          coach_id: string
          id?: string
          reserved_micro_usd: number
          started_at?: string
          workspace_id: string
        }
        Update: {
          coach_id?: string
          id?: string
          reserved_micro_usd?: number
          started_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_calls_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_chat_notices: {
        Row: {
          client_removed: number
          dropped: number
          user_id: string
          workspace_id: string
        }
        Insert: {
          client_removed?: number
          dropped?: number
          user_id: string
          workspace_id: string
        }
        Update: {
          client_removed?: number
          dropped?: number
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_chat_notices_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_coach_day: {
        Row: {
          calls: number
          coach_id: string
          day: string
          micro_usd: number
        }
        Insert: {
          calls?: number
          coach_id: string
          day: string
          micro_usd?: number
        }
        Update: {
          calls?: number
          coach_id?: string
          day?: string
          micro_usd?: number
        }
        Relationships: []
      }
      assistant_feedback: {
        Row: {
          answer_kind: string
          coach_id: string
          created_at: string
          id: string
          question: string | null
          reason: string | null
          thumb: string
          workspace_id: string
        }
        Insert: {
          answer_kind: string
          coach_id: string
          created_at?: string
          id?: string
          question?: string | null
          reason?: string | null
          thumb: string
          workspace_id: string
        }
        Update: {
          answer_kind?: string
          coach_id?: string
          created_at?: string
          id?: string
          question?: string | null
          reason?: string | null
          thumb?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_feedback_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_messages: {
        Row: {
          card: Json | null
          created_at: string
          id: string
          role: string
          seq: number
          text: string
          thread_id: string
        }
        Insert: {
          card?: Json | null
          created_at?: string
          id: string
          role: string
          seq?: never
          text?: string
          thread_id: string
        }
        Update: {
          card?: Json | null
          created_at?: string
          id?: string
          role?: string
          seq?: never
          text?: string
          thread_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "assistant_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_spend: {
        Row: {
          micro_usd: number
          month: string
          stopped_at: string | null
        }
        Insert: {
          micro_usd: number
          month: string
          stopped_at?: string | null
        }
        Update: {
          micro_usd?: number
          month?: string
          stopped_at?: string | null
        }
        Relationships: []
      }
      assistant_thread_clients: {
        Row: {
          client_id: string
          thread_id: string
        }
        Insert: {
          client_id: string
          thread_id: string
        }
        Update: {
          client_id?: string
          thread_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_thread_clients_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "assistant_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_threads: {
        Row: {
          created_at: string
          id: string
          last_at: string
          note: string
          tainted: boolean
          title: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id: string
          last_at?: string
          note?: string
          tainted?: boolean
          title: string
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          last_at?: string
          note?: string
          tainted?: boolean
          title?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assistant_threads_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      assistant_usage: {
        Row: {
          bucket: string
          calls: number
          scope: string
          subject: string
        }
        Insert: {
          bucket: string
          calls: number
          scope: string
          subject: string
        }
        Update: {
          bucket?: string
          calls?: number
          scope?: string
          subject?: string
        }
        Relationships: []
      }
      automation_runs: {
        Row: {
          body: string | null
          client_id: string
          created_at: string
          dedupe_key: string
          form_id: string | null
          id: string
          key: string
          push_id: string | null
          pushed: boolean
          reason: string | null
          status: string
          title: string | null
          updated_at: string
          workout_id: string | null
          workspace_id: string
        }
        Insert: {
          body?: string | null
          client_id: string
          created_at?: string
          dedupe_key: string
          form_id?: string | null
          id?: string
          key: string
          push_id?: string | null
          pushed?: boolean
          reason?: string | null
          status: string
          title?: string | null
          updated_at?: string
          workout_id?: string | null
          workspace_id: string
        }
        Update: {
          body?: string | null
          client_id?: string
          created_at?: string
          dedupe_key?: string
          form_id?: string | null
          id?: string
          key?: string
          push_id?: string | null
          pushed?: boolean
          reason?: string | null
          status?: string
          title?: string | null
          updated_at?: string
          workout_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "automation_runs_form_id_fkey"
            columns: ["form_id"]
            isOneToOne: false
            referencedRelation: "client_forms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_runs_workout_id_fkey"
            columns: ["workout_id"]
            isOneToOne: false
            referencedRelation: "workouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_runs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_settings: {
        Row: {
          client_id: string | null
          deliver_card: boolean
          deliver_push: boolean
          enabled: boolean
          id: string
          key: string
          name: string | null
          params: Json
          source_insight_id: string | null
          status: string
          updated_at: string
          updated_by: string | null
          wording: Json
          workspace_id: string
        }
        Insert: {
          client_id?: string | null
          deliver_card?: boolean
          deliver_push?: boolean
          enabled?: boolean
          id?: string
          key: string
          name?: string | null
          params?: Json
          source_insight_id?: string | null
          status?: string
          updated_at?: string
          updated_by?: string | null
          wording?: Json
          workspace_id: string
        }
        Update: {
          client_id?: string | null
          deliver_card?: boolean
          deliver_push?: boolean
          enabled?: boolean
          id?: string
          key?: string
          name?: string | null
          params?: Json
          source_insight_id?: string | null
          status?: string
          updated_at?: string
          updated_by?: string | null
          wording?: Json
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "automation_settings_source_insight_id_fkey"
            columns: ["source_insight_id"]
            isOneToOne: false
            referencedRelation: "client_insights"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_settings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      award_bonus_queue: {
        Row: {
          client_id: string
          created_at: string
          earned_at: string
          earned_log_id: string
          id: string
          kind: string
          seq: number
          sticker_key: string | null
          value: number | null
          workspace_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          earned_at: string
          earned_log_id: string
          id?: string
          kind: string
          seq?: never
          sticker_key?: string | null
          value?: number | null
          workspace_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          earned_at?: string
          earned_log_id?: string
          id?: string
          kind?: string
          seq?: never
          sticker_key?: string | null
          value?: number | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "award_bonus_queue_earned_log_id_fkey"
            columns: ["earned_log_id"]
            isOneToOne: false
            referencedRelation: "workout_logs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "award_bonus_queue_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      award_catchup_attempts: {
        Row: {
          attempts: number
          last_attempt_at: string
          log_id: string
        }
        Insert: {
          attempts?: number
          last_attempt_at?: string
          log_id: string
        }
        Update: {
          attempts?: number
          last_attempt_at?: string
          log_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "award_catchup_attempts_log_id_fkey"
            columns: ["log_id"]
            isOneToOne: true
            referencedRelation: "workout_logs"
            referencedColumns: ["id"]
          },
        ]
      }
      awards: {
        Row: {
          client_id: string
          created_at: string
          ladder_sticker_key: string | null
          log_id: string
          log_revision: number
          result: Json
          workspace_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          ladder_sticker_key?: string | null
          log_id: string
          log_revision?: number
          result: Json
          workspace_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          ladder_sticker_key?: string | null
          log_id?: string
          log_revision?: number
          result?: Json
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "awards_log_id_fkey"
            columns: ["log_id"]
            isOneToOne: true
            referencedRelation: "workout_logs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "awards_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_cancel_requests: {
        Row: {
          cancelled_at: string | null
          closed_at: string | null
          ended_at: string | null
          failed_reason: string | null
          id: string
          razorpay_subscription_id: string
          requested_at: string
          requested_by: string | null
          source: string
          status: string
          workspace_id: string
        }
        Insert: {
          cancelled_at?: string | null
          closed_at?: string | null
          ended_at?: string | null
          failed_reason?: string | null
          id?: string
          razorpay_subscription_id: string
          requested_at?: string
          requested_by?: string | null
          source: string
          status?: string
          workspace_id: string
        }
        Update: {
          cancelled_at?: string | null
          closed_at?: string | null
          ended_at?: string | null
          failed_reason?: string | null
          id?: string
          razorpay_subscription_id?: string
          requested_at?: string
          requested_by?: string | null
          source?: string
          status?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_cancel_requests_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_checkout_attempts: {
        Row: {
          checked_at: string | null
          created_at: string
          created_by: string | null
          id: string
          interval: Database["public"]["Enums"]["billing_interval"]
          market: Database["public"]["Enums"]["billing_market"]
          razorpay_plan_id: string | null
          razorpay_subscription_id: string
          status: string
          tier_code: Database["public"]["Enums"]["billing_tier"]
          workspace_id: string
        }
        Insert: {
          checked_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          interval: Database["public"]["Enums"]["billing_interval"]
          market: Database["public"]["Enums"]["billing_market"]
          razorpay_plan_id?: string | null
          razorpay_subscription_id: string
          status?: string
          tier_code: Database["public"]["Enums"]["billing_tier"]
          workspace_id: string
        }
        Update: {
          checked_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          interval?: Database["public"]["Enums"]["billing_interval"]
          market?: Database["public"]["Enums"]["billing_market"]
          razorpay_plan_id?: string | null
          razorpay_subscription_id?: string
          status?: string
          tier_code?: Database["public"]["Enums"]["billing_tier"]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_checkout_attempts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_consent_versions: {
        Row: {
          created_at: string
          id: string
          sentence: string
        }
        Insert: {
          created_at?: string
          id: string
          sentence: string
        }
        Update: {
          created_at?: string
          id?: string
          sentence?: string
        }
        Relationships: []
      }
      billing_credit_notes: {
        Row: {
          amount_minor: number
          billing_invoice_id: string
          cgst_minor: number
          currency: string
          fy: string
          id: string
          igst_minor: number
          is_test: boolean
          issued_at: string
          number: string
          sgst_minor: number
          taxable_minor: number
        }
        Insert: {
          amount_minor: number
          billing_invoice_id: string
          cgst_minor?: number
          currency: string
          fy: string
          id?: string
          igst_minor?: number
          is_test: boolean
          issued_at?: string
          number: string
          sgst_minor?: number
          taxable_minor: number
        }
        Update: {
          amount_minor?: number
          billing_invoice_id?: string
          cgst_minor?: number
          currency?: string
          fy?: string
          id?: string
          igst_minor?: number
          is_test?: boolean
          issued_at?: string
          number?: string
          sgst_minor?: number
          taxable_minor?: number
        }
        Relationships: [
          {
            foreignKeyName: "billing_credit_notes_billing_invoice_id_fkey"
            columns: ["billing_invoice_id"]
            isOneToOne: true
            referencedRelation: "billing_invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_email_log: {
        Row: {
          about: string
          kind: string
          sent_at: string
          workspace_id: string
        }
        Insert: {
          about: string
          kind: string
          sent_at?: string
          workspace_id: string
        }
        Update: {
          about?: string
          kind?: string
          sent_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_email_log_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_email_outbox: {
        Row: {
          attempts: number
          claimed_at: string | null
          created_at: string
          email_key: string
          first_claimed_at: string | null
          handled_at: string | null
          handled_by: string | null
          handled_note: string | null
          id: string
          kind: string
          payment_id: string | null
          plan_interval: Database["public"]["Enums"]["billing_interval"] | null
          plan_tier: Database["public"]["Enums"]["billing_tier"] | null
          razorpay_subscription_id: string
          reason: string | null
          renews_at: string | null
          sent_at: string | null
          status: string
          workspace_id: string
        }
        Insert: {
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          email_key: string
          first_claimed_at?: string | null
          handled_at?: string | null
          handled_by?: string | null
          handled_note?: string | null
          id?: string
          kind: string
          payment_id?: string | null
          plan_interval?: Database["public"]["Enums"]["billing_interval"] | null
          plan_tier?: Database["public"]["Enums"]["billing_tier"] | null
          razorpay_subscription_id: string
          reason?: string | null
          renews_at?: string | null
          sent_at?: string | null
          status?: string
          workspace_id: string
        }
        Update: {
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          email_key?: string
          first_claimed_at?: string | null
          handled_at?: string | null
          handled_by?: string | null
          handled_note?: string | null
          id?: string
          kind?: string
          payment_id?: string | null
          plan_interval?: Database["public"]["Enums"]["billing_interval"] | null
          plan_tier?: Database["public"]["Enums"]["billing_tier"] | null
          razorpay_subscription_id?: string
          reason?: string | null
          renews_at?: string | null
          sent_at?: string | null
          status?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_email_outbox_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "billing_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_email_outbox_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_events: {
        Row: {
          attempts: number
          error: string | null
          event_type: string
          flag: string | null
          handled_at: string | null
          handled_by: string | null
          handled_note: string | null
          id: string
          next_retry_at: string | null
          payload: Json
          processed_at: string | null
          razorpay_event_id: string
          received_at: string
          workspace_id: string | null
          workspace_name: string | null
        }
        Insert: {
          attempts?: number
          error?: string | null
          event_type: string
          flag?: string | null
          handled_at?: string | null
          handled_by?: string | null
          handled_note?: string | null
          id?: string
          next_retry_at?: string | null
          payload: Json
          processed_at?: string | null
          razorpay_event_id: string
          received_at?: string
          workspace_id?: string | null
          workspace_name?: string | null
        }
        Update: {
          attempts?: number
          error?: string | null
          event_type?: string
          flag?: string | null
          handled_at?: string | null
          handled_by?: string | null
          handled_note?: string | null
          id?: string
          next_retry_at?: string | null
          payload?: Json
          processed_at?: string | null
          razorpay_event_id?: string
          received_at?: string
          workspace_id?: string | null
          workspace_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "billing_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_invoice_counters: {
        Row: {
          fy: string
          next_no: number
          prefix: string
        }
        Insert: {
          fy: string
          next_no?: number
          prefix: string
        }
        Update: {
          fy?: string
          next_no?: number
          prefix?: string
        }
        Relationships: []
      }
      billing_invoices: {
        Row: {
          amount_minor: number
          billing_payment_id: string
          buyer_gstin: string | null
          buyer_name: string | null
          buyer_state_code: string | null
          cgst_minor: number
          currency: string
          fy: string
          id: string
          igst_minor: number
          is_test: boolean
          issued_at: string
          number: string
          place_of_supply: string | null
          sgst_minor: number
          taxable_minor: number
          workspace_id: string | null
          workspace_name: string | null
        }
        Insert: {
          amount_minor: number
          billing_payment_id: string
          buyer_gstin?: string | null
          buyer_name?: string | null
          buyer_state_code?: string | null
          cgst_minor?: number
          currency: string
          fy: string
          id?: string
          igst_minor?: number
          is_test: boolean
          issued_at?: string
          number: string
          place_of_supply?: string | null
          sgst_minor?: number
          taxable_minor: number
          workspace_id?: string | null
          workspace_name?: string | null
        }
        Update: {
          amount_minor?: number
          billing_payment_id?: string
          buyer_gstin?: string | null
          buyer_name?: string | null
          buyer_state_code?: string | null
          cgst_minor?: number
          currency?: string
          fy?: string
          id?: string
          igst_minor?: number
          is_test?: boolean
          issued_at?: string
          number?: string
          place_of_supply?: string | null
          sgst_minor?: number
          taxable_minor?: number
          workspace_id?: string | null
          workspace_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "billing_invoices_billing_payment_id_fkey"
            columns: ["billing_payment_id"]
            isOneToOne: true
            referencedRelation: "billing_payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_invoices_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_payments: {
        Row: {
          amount_minor: number
          card_issuer_country: string | null
          card_last4: string | null
          card_network: string | null
          charge_after_cancel: boolean
          created_at: string
          currency: string
          fee_minor: number | null
          id: string
          initiated_by: string | null
          interval: Database["public"]["Enums"]["billing_interval"] | null
          invoice_paid_at: string | null
          list_amount_minor: number | null
          method: string | null
          paid_at: string | null
          period_end: string | null
          period_start: string | null
          price_book: number | null
          promo_code: string | null
          razorpay_payment_id: string
          razorpay_subscription_id: string | null
          refund_mark: string | null
          status: string
          tax_minor: number | null
          tier_code: Database["public"]["Enums"]["billing_tier"] | null
          upi_id: string | null
          workspace_id: string | null
          workspace_name: string | null
        }
        Insert: {
          amount_minor: number
          card_issuer_country?: string | null
          card_last4?: string | null
          card_network?: string | null
          charge_after_cancel?: boolean
          created_at?: string
          currency: string
          fee_minor?: number | null
          id?: string
          initiated_by?: string | null
          interval?: Database["public"]["Enums"]["billing_interval"] | null
          invoice_paid_at?: string | null
          list_amount_minor?: number | null
          method?: string | null
          paid_at?: string | null
          period_end?: string | null
          period_start?: string | null
          price_book?: number | null
          promo_code?: string | null
          razorpay_payment_id: string
          razorpay_subscription_id?: string | null
          refund_mark?: string | null
          status: string
          tax_minor?: number | null
          tier_code?: Database["public"]["Enums"]["billing_tier"] | null
          upi_id?: string | null
          workspace_id?: string | null
          workspace_name?: string | null
        }
        Update: {
          amount_minor?: number
          card_issuer_country?: string | null
          card_last4?: string | null
          card_network?: string | null
          charge_after_cancel?: boolean
          created_at?: string
          currency?: string
          fee_minor?: number | null
          id?: string
          initiated_by?: string | null
          interval?: Database["public"]["Enums"]["billing_interval"] | null
          invoice_paid_at?: string | null
          list_amount_minor?: number | null
          method?: string | null
          paid_at?: string | null
          period_end?: string | null
          period_start?: string | null
          price_book?: number | null
          promo_code?: string | null
          razorpay_payment_id?: string
          razorpay_subscription_id?: string | null
          refund_mark?: string | null
          status?: string
          tax_minor?: number | null
          tier_code?: Database["public"]["Enums"]["billing_tier"] | null
          upi_id?: string | null
          workspace_id?: string | null
          workspace_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "billing_payments_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_renewal_consents: {
        Row: {
          agreed_at: string
          amount_minor: number
          consent_version: string
          currency: string
          first_payment_at: string | null
          id: string
          interval: Database["public"]["Enums"]["billing_interval"]
          razorpay_subscription_id: string
          tier_code: Database["public"]["Enums"]["billing_tier"]
          user_id: string | null
          user_name: string
          workspace_id: string | null
          workspace_name: string
        }
        Insert: {
          agreed_at?: string
          amount_minor: number
          consent_version: string
          currency: string
          first_payment_at?: string | null
          id?: string
          interval: Database["public"]["Enums"]["billing_interval"]
          razorpay_subscription_id: string
          tier_code: Database["public"]["Enums"]["billing_tier"]
          user_id?: string | null
          user_name: string
          workspace_id?: string | null
          workspace_name: string
        }
        Update: {
          agreed_at?: string
          amount_minor?: number
          consent_version?: string
          currency?: string
          first_payment_at?: string | null
          id?: string
          interval?: Database["public"]["Enums"]["billing_interval"]
          razorpay_subscription_id?: string
          tier_code?: Database["public"]["Enums"]["billing_tier"]
          user_id?: string | null
          user_name?: string
          workspace_id?: string | null
          workspace_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_renewal_consents_consent_version_fkey"
            columns: ["consent_version"]
            isOneToOne: false
            referencedRelation: "billing_consent_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_renewal_consents_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_tiers: {
        Row: {
          active: boolean
          amount_minor: number
          client_limit: number
          code: Database["public"]["Enums"]["billing_tier"]
          id: string
          interval: Database["public"]["Enums"]["billing_interval"] | null
          market: Database["public"]["Enums"]["billing_market"]
          price_book: number
          razorpay_plan_id: string | null
          sort: number
        }
        Insert: {
          active?: boolean
          amount_minor: number
          client_limit: number
          code: Database["public"]["Enums"]["billing_tier"]
          id?: string
          interval?: Database["public"]["Enums"]["billing_interval"] | null
          market: Database["public"]["Enums"]["billing_market"]
          price_book?: number
          razorpay_plan_id?: string | null
          sort?: number
        }
        Update: {
          active?: boolean
          amount_minor?: number
          client_limit?: number
          code?: Database["public"]["Enums"]["billing_tier"]
          id?: string
          interval?: Database["public"]["Enums"]["billing_interval"] | null
          market?: Database["public"]["Enums"]["billing_market"]
          price_book?: number
          razorpay_plan_id?: string | null
          sort?: number
        }
        Relationships: []
      }
      body_measurement_values: {
        Row: {
          measurement_id: string
          metric_key: string
          value: number
        }
        Insert: {
          measurement_id: string
          metric_key: string
          value: number
        }
        Update: {
          measurement_id?: string
          metric_key?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "body_measurement_values_measurement_id_fkey"
            columns: ["measurement_id"]
            isOneToOne: false
            referencedRelation: "body_measurements"
            referencedColumns: ["id"]
          },
        ]
      }
      body_measurements: {
        Row: {
          attachment_path: string | null
          client_id: string
          created_at: string
          entered_by: string | null
          id: string
          measured_on: string
          source: string
          workspace_id: string
        }
        Insert: {
          attachment_path?: string | null
          client_id: string
          created_at?: string
          entered_by?: string | null
          id?: string
          measured_on: string
          source: string
          workspace_id: string
        }
        Update: {
          attachment_path?: string | null
          client_id?: string
          created_at?: string
          entered_by?: string | null
          id?: string
          measured_on?: string
          source?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "body_measurements_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      body_metrics: {
        Row: {
          client_id: string
          created_at: string
          edited_by: string | null
          edited_by_role: string | null
          entered_by: string | null
          entered_by_role: string
          external_id: string | null
          id: string
          measured_at: string | null
          measured_on: string
          metric_key: string
          source: string
          updated_at: string
          value: number
          workspace_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          edited_by?: string | null
          edited_by_role?: string | null
          entered_by?: string | null
          entered_by_role: string
          external_id?: string | null
          id?: string
          measured_at?: string | null
          measured_on: string
          metric_key: string
          source: string
          updated_at?: string
          value: number
          workspace_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          edited_by?: string | null
          edited_by_role?: string | null
          entered_by?: string | null
          entered_by_role?: string
          external_id?: string | null
          id?: string
          measured_at?: string | null
          measured_on?: string
          metric_key?: string
          source?: string
          updated_at?: string
          value?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "body_metrics_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      broadcast_messages: {
        Row: {
          broadcast_id: string
          client_id: string
          message_id: string
          workspace_id: string
        }
        Insert: {
          broadcast_id: string
          client_id: string
          message_id: string
          workspace_id: string
        }
        Update: {
          broadcast_id?: string
          client_id?: string
          message_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "broadcast_messages_broadcast_id_fkey"
            columns: ["broadcast_id"]
            isOneToOne: false
            referencedRelation: "broadcasts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "broadcast_messages_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: true
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "broadcast_messages_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      broadcasts: {
        Row: {
          audience: Json
          body: string
          client_req_id: string
          created_at: string
          id: string
          recipient_count: number
          scheduled_for: string | null
          sender_id: string
          show_label: boolean
          skipped_count: number
          status: string
          workspace_id: string
        }
        Insert: {
          audience: Json
          body: string
          client_req_id: string
          created_at?: string
          id?: string
          recipient_count?: number
          scheduled_for?: string | null
          sender_id: string
          show_label?: boolean
          skipped_count?: number
          status?: string
          workspace_id: string
        }
        Update: {
          audience?: Json
          body?: string
          client_req_id?: string
          created_at?: string
          id?: string
          recipient_count?: number
          scheduled_for?: string | null
          sender_id?: string
          show_label?: boolean
          skipped_count?: number
          status?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "broadcasts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_reports: {
        Row: {
          created_at: string
          group_id: string | null
          group_message_id: string | null
          id: string
          note: string
          reason: string
          reporter_id: string
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
          target_author_id: string | null
          target_body: string
          target_image_count: number
          workspace_id: string
        }
        Insert: {
          created_at?: string
          group_id?: string | null
          group_message_id?: string | null
          id?: string
          note?: string
          reason: string
          reporter_id: string
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          target_author_id?: string | null
          target_body?: string
          target_image_count?: number
          workspace_id: string
        }
        Update: {
          created_at?: string
          group_id?: string | null
          group_message_id?: string | null
          id?: string
          note?: string
          reason?: string
          reporter_id?: string
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          target_author_id?: string | null
          target_body?: string
          target_image_count?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_reports_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "group_chats"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_reports_group_message_id_fkey"
            columns: ["group_message_id"]
            isOneToOne: false
            referencedRelation: "group_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_reports_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      checkin_schedules: {
        Row: {
          client_id: string
          enabled: boolean
          every_weeks: number
          id: string
          last_run_at: string | null
          local_time: string
          next_run_at: string | null
          template_id: string | null
          updated_at: string
          updated_by: string | null
          weekday: number
          workspace_id: string
        }
        Insert: {
          client_id: string
          enabled?: boolean
          every_weeks?: number
          id?: string
          last_run_at?: string | null
          local_time: string
          next_run_at?: string | null
          template_id?: string | null
          updated_at?: string
          updated_by?: string | null
          weekday: number
          workspace_id: string
        }
        Update: {
          client_id?: string
          enabled?: boolean
          every_weeks?: number
          id?: string
          last_run_at?: string | null
          local_time?: string
          next_run_at?: string | null
          template_id?: string | null
          updated_at?: string
          updated_by?: string | null
          weekday?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkin_schedules_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "form_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checkin_schedules_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_added_workouts: {
        Row: {
          client_id: string
          created_at: string
          day: string
          id: string
          log_id: string | null
          name: string
          removed_at: string | null
          removed_by: string | null
          source_id: string | null
          source_kind: string
          workspace_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          day: string
          id: string
          log_id?: string | null
          name: string
          removed_at?: string | null
          removed_by?: string | null
          source_id?: string | null
          source_kind: string
          workspace_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          day?: string
          id?: string
          log_id?: string | null
          name?: string
          removed_at?: string | null
          removed_by?: string | null
          source_id?: string | null
          source_kind?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_added_workouts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_assistant_choices: {
        Row: {
          allowed: boolean
          client_id: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          allowed: boolean
          client_id: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          allowed?: boolean
          client_id?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_assistant_choices_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_documents: {
        Row: {
          client_id: string
          content_type: string
          created_at: string
          id: string
          name: string
          shared_with_client: boolean
          size_bytes: number
          storage_path: string
          uploaded_by: string | null
          workspace_id: string
        }
        Insert: {
          client_id: string
          content_type: string
          created_at?: string
          id?: string
          name: string
          shared_with_client?: boolean
          size_bytes: number
          storage_path: string
          uploaded_by?: string | null
          workspace_id: string
        }
        Update: {
          client_id?: string
          content_type?: string
          created_at?: string
          id?: string
          name?: string
          shared_with_client?: boolean
          size_bytes?: number
          storage_path?: string
          uploaded_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_documents_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_energy_settings: {
        Row: {
          base_factor: number
          client_id: string
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          base_factor?: number
          client_id: string
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          base_factor?: number
          client_id?: string
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_energy_settings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_flags: {
        Row: {
          assessment_id: string | null
          client_change: string | null
          client_changed_at: string | null
          client_id: string | null
          client_note: string
          coach_seen_at: string | null
          created_at: string
          created_by: string | null
          id: string
          note: string
          region: string | null
          resolved_on: string | null
          side: string
          since: string
          status: string
          type: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          assessment_id?: string | null
          client_change?: string | null
          client_changed_at?: string | null
          client_id?: string | null
          client_note?: string
          coach_seen_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string
          region?: string | null
          resolved_on?: string | null
          side?: string
          since?: string
          status?: string
          type: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          assessment_id?: string | null
          client_change?: string | null
          client_changed_at?: string | null
          client_id?: string | null
          client_note?: string
          coach_seen_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string
          region?: string | null
          resolved_on?: string | null
          side?: string
          since?: string
          status?: string
          type?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_flags_assessment_fkey"
            columns: ["assessment_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "assessments"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "client_flags_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_food_notes: {
        Row: {
          cannot_eat: string[]
          cannot_eat_own: string[]
          client_id: string
          coach_seen_at: string | null
          diet: string[]
          diet_own: string[]
          leave_out: string[]
          leave_out_own: string[]
          like_meals: string[]
          like_proteins: string[]
          updated_at: string
          weeknight_minutes: number | null
          workspace_id: string
        }
        Insert: {
          cannot_eat?: string[]
          cannot_eat_own?: string[]
          client_id: string
          coach_seen_at?: string | null
          diet?: string[]
          diet_own?: string[]
          leave_out?: string[]
          leave_out_own?: string[]
          like_meals?: string[]
          like_proteins?: string[]
          updated_at?: string
          weeknight_minutes?: number | null
          workspace_id: string
        }
        Update: {
          cannot_eat?: string[]
          cannot_eat_own?: string[]
          client_id?: string
          coach_seen_at?: string | null
          diet?: string[]
          diet_own?: string[]
          leave_out?: string[]
          leave_out_own?: string[]
          like_meals?: string[]
          like_proteins?: string[]
          updated_at?: string
          weeknight_minutes?: number | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_food_notes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_form_answers: {
        Row: {
          answered_by: string | null
          created_at: string
          form_id: string
          question_id: string
          updated_at: string
          value: Json
          workspace_id: string
        }
        Insert: {
          answered_by?: string | null
          created_at?: string
          form_id: string
          question_id: string
          updated_at?: string
          value: Json
          workspace_id: string
        }
        Update: {
          answered_by?: string | null
          created_at?: string
          form_id?: string
          question_id?: string
          updated_at?: string
          value?: Json
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_form_answers_form_id_fkey"
            columns: ["form_id"]
            isOneToOne: false
            referencedRelation: "client_forms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_form_answers_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_forms: {
        Row: {
          attached_at: string | null
          client_id: string | null
          created_at: string
          created_by: string | null
          filled_by: string
          flag_count: number
          id: string
          lineage_id: string
          name: string
          note: string
          pending_invite_id: string | null
          person_name: string | null
          progress: number
          reminded_at: string | null
          reviewed_at: string | null
          snapshot: Json
          source_form_id: string | null
          started_at: string | null
          status: string
          submitted_at: string | null
          template_id: string | null
          updated_at: string
          version: number
          workspace_id: string
        }
        Insert: {
          attached_at?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          filled_by?: string
          flag_count?: number
          id?: string
          lineage_id: string
          name: string
          note?: string
          pending_invite_id?: string | null
          person_name?: string | null
          progress?: number
          reminded_at?: string | null
          reviewed_at?: string | null
          snapshot: Json
          source_form_id?: string | null
          started_at?: string | null
          status: string
          submitted_at?: string | null
          template_id?: string | null
          updated_at?: string
          version: number
          workspace_id: string
        }
        Update: {
          attached_at?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          filled_by?: string
          flag_count?: number
          id?: string
          lineage_id?: string
          name?: string
          note?: string
          pending_invite_id?: string | null
          person_name?: string | null
          progress?: number
          reminded_at?: string | null
          reviewed_at?: string | null
          snapshot?: Json
          source_form_id?: string | null
          started_at?: string | null
          status?: string
          submitted_at?: string | null
          template_id?: string | null
          updated_at?: string
          version?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_forms_pending_invite_id_fkey"
            columns: ["pending_invite_id"]
            isOneToOne: false
            referencedRelation: "client_invites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_forms_source_form_id_fkey"
            columns: ["source_form_id"]
            isOneToOne: false
            referencedRelation: "client_forms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_forms_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "form_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_forms_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_goals: {
        Row: {
          client_id: string
          goal: string
          target_date: string | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          client_id: string
          goal: string
          target_date?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          client_id?: string
          goal?: string
          target_date?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_goals_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_insights: {
        Row: {
          actions: Json
          category: string
          client_id: string
          coach_note: string | null
          created_at: string
          dismiss_reason: string | null
          evidence: Json
          first_seen_at: string
          id: string
          last_seen_at: string
          period_end: string
          period_key: string
          period_start: string
          resolved_at: string | null
          rule_key: string
          severity: number
          status: string
          sufficiency: string
          summary: string
          times_updated: number
          title: string
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          actions?: Json
          category: string
          client_id: string
          coach_note?: string | null
          created_at?: string
          dismiss_reason?: string | null
          evidence?: Json
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          period_end: string
          period_key: string
          period_start: string
          resolved_at?: string | null
          rule_key: string
          severity?: number
          status?: string
          sufficiency: string
          summary: string
          times_updated?: number
          title: string
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          actions?: Json
          category?: string
          client_id?: string
          coach_note?: string | null
          created_at?: string
          dismiss_reason?: string | null
          evidence?: Json
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          period_end?: string
          period_key?: string
          period_start?: string
          resolved_at?: string | null
          rule_key?: string
          severity?: number
          status?: string
          sufficiency?: string
          summary?: string
          times_updated?: number
          title?: string
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_insights_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_invite_plan_items: {
        Row: {
          created_at: string
          id: string
          invite_id: string
          position: number
          program_id: string | null
          start_on: string
          workout_id: string | null
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          invite_id: string
          position?: number
          program_id?: string | null
          start_on: string
          workout_id?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          invite_id?: string
          position?: number
          program_id?: string | null
          start_on?: string
          workout_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_invite_plan_items_invite_id_fkey"
            columns: ["invite_id"]
            isOneToOne: false
            referencedRelation: "client_invites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_invite_plan_items_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: false
            referencedRelation: "programs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_invite_plan_items_workout_id_fkey"
            columns: ["workout_id"]
            isOneToOne: false
            referencedRelation: "workouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_invite_plan_items_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_invites: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          created_at: string | null
          created_by: string | null
          email: string
          expires_at: string
          first_name: string
          full_name: string
          id: string
          last_name: string
          sent_at: string
          token_hash: string
          workspace_id: string
        }
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string | null
          created_by?: string | null
          email: string
          expires_at?: string
          first_name?: string
          full_name?: string
          id?: string
          last_name?: string
          sent_at?: string
          token_hash: string
          workspace_id: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string | null
          created_by?: string | null
          email?: string
          expires_at?: string
          first_name?: string
          full_name?: string
          id?: string
          last_name?: string
          sent_at?: string
          token_hash?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_invites_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_limitations: {
        Row: {
          body: string
          client_id: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          body?: string
          client_id: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          body?: string
          client_id?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_limitations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_meal_plan_choices: {
        Row: {
          assignment_id: string
          created_at: string
          day: string
          id: string
          item: Json | null
          kind: string
          picks: Json | null
          plan_item_id: string
          slot: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          assignment_id: string
          created_at?: string
          day: string
          id?: string
          item?: Json | null
          kind: string
          picks?: Json | null
          plan_item_id: string
          slot: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          assignment_id?: string
          created_at?: string
          day?: string
          id?: string
          item?: Json | null
          kind?: string
          picks?: Json | null
          plan_item_id?: string
          slot?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_meal_plan_choices_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "client_meal_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_meal_plan_choices_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_meal_plan_days: {
        Row: {
          assignment_id: string
          cleared: boolean
          day: string
          id: string
          items: Json
          slot: string
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          assignment_id: string
          cleared?: boolean
          day: string
          id?: string
          items?: Json
          slot: string
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          assignment_id?: string
          cleared?: boolean
          day?: string
          id?: string
          items?: Json
          slot?: string
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_meal_plan_days_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "client_meal_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_meal_plan_days_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_meal_plans: {
        Row: {
          assigned_by: string | null
          client_id: string
          created_at: string
          ended_at: string | null
          ends_on: string
          id: string
          plan_id: string
          starts_on: string
          status: string
          version_id: string
          workspace_id: string
        }
        Insert: {
          assigned_by?: string | null
          client_id: string
          created_at?: string
          ended_at?: string | null
          ends_on: string
          id?: string
          plan_id: string
          starts_on: string
          status?: string
          version_id: string
          workspace_id: string
        }
        Update: {
          assigned_by?: string | null
          client_id?: string
          created_at?: string
          ended_at?: string | null
          ends_on?: string
          id?: string
          plan_id?: string
          starts_on?: string
          status?: string
          version_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_meal_plans_workspace_id_plan_id_fkey"
            columns: ["workspace_id", "plan_id"]
            isOneToOne: false
            referencedRelation: "meal_plans"
            referencedColumns: ["workspace_id", "id"]
          },
          {
            foreignKeyName: "client_meal_plans_workspace_id_version_id_fkey"
            columns: ["workspace_id", "version_id"]
            isOneToOne: false
            referencedRelation: "meal_plan_versions"
            referencedColumns: ["workspace_id", "id"]
          },
        ]
      }
      client_metric_prefs: {
        Row: {
          client_id: string
          hidden: string[]
          required: string[]
          tile_order: string[]
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          client_id: string
          hidden?: string[]
          required?: string[]
          tile_order?: string[]
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          client_id?: string
          hidden?: string[]
          required?: string[]
          tile_order?: string[]
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_metric_prefs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_notes: {
        Row: {
          body: string
          client_id: string
          created_at: string
          created_by: string | null
          id: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          body: string
          client_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          body?: string
          client_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_notes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_settings: {
        Row: {
          allow_workout_swap: boolean
          created_at: string
          updated_at: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          allow_workout_swap?: boolean
          created_at?: string
          updated_at?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          allow_workout_swap?: boolean
          created_at?: string
          updated_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_settings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_stats: {
        Row: {
          best_streak: number
          client_id: string
          journey_week: number
          lifetime_volume_kg: number
          pr_count: number
          streak: number
          streak_week: string | null
          updated_at: string
          workouts: number
          workspace_id: string
        }
        Insert: {
          best_streak?: number
          client_id: string
          journey_week?: number
          lifetime_volume_kg?: number
          pr_count?: number
          streak?: number
          streak_week?: string | null
          updated_at?: string
          workouts?: number
          workspace_id: string
        }
        Update: {
          best_streak?: number
          client_id?: string
          journey_week?: number
          lifetime_volume_kg?: number
          pr_count?: number
          streak?: number
          streak_week?: string | null
          updated_at?: string
          workouts?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_stats_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_task_completions: {
        Row: {
          client_id: string
          completed_at: string
          completed_by: string | null
          id: string
          occurred_on: string | null
          task_id: string
          workspace_id: string
        }
        Insert: {
          client_id: string
          completed_at?: string
          completed_by?: string | null
          id?: string
          occurred_on?: string | null
          task_id: string
          workspace_id: string
        }
        Update: {
          client_id?: string
          completed_at?: string
          completed_by?: string | null
          id?: string
          occurred_on?: string | null
          task_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_task_completions_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "client_tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_task_completions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_tasks: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          due_on: string | null
          id: string
          kind: string
          note: string
          repeat: string
          title: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          id?: string
          kind?: string
          note?: string
          repeat?: string
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          id?: string
          kind?: string
          note?: string
          repeat?: string
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_tasks_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_weekly_drafts: {
        Row: {
          client_id: string
          created_at: string
          edited_at: string | null
          edited_by: string | null
          id: string
          message: string
          message_id: string | null
          sent_at: string | null
          sent_by: string | null
          status: string
          summary: Json
          updated_at: string
          week_start: string
          workspace_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          edited_at?: string | null
          edited_by?: string | null
          id?: string
          message: string
          message_id?: string | null
          sent_at?: string | null
          sent_by?: string | null
          status?: string
          summary?: Json
          updated_at?: string
          week_start: string
          workspace_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          edited_at?: string | null
          edited_by?: string | null
          id?: string
          message?: string
          message_id?: string | null
          sent_at?: string | null
          sent_by?: string | null
          status?: string
          summary?: Json
          updated_at?: string
          week_start?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_weekly_drafts_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_weekly_drafts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      closed_workspace_clients: {
        Row: {
          closed_at: string
          first_name: string
          joined_at: string | null
          last_name: string
          user_id: string
          workspace_name: string
        }
        Insert: {
          closed_at?: string
          first_name?: string
          joined_at?: string | null
          last_name?: string
          user_id: string
          workspace_name: string
        }
        Update: {
          closed_at?: string
          first_name?: string
          joined_at?: string | null
          last_name?: string
          user_id?: string
          workspace_name?: string
        }
        Relationships: []
      }
      coach_home_prefs: {
        Row: {
          coach_id: string
          collapsed: string[]
          hidden: string[]
          period: Database["public"]["Enums"]["coach_home_period"]
          period_from: string | null
          period_to: string | null
          section_order: string[]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          coach_id?: string
          collapsed?: string[]
          hidden?: string[]
          period?: Database["public"]["Enums"]["coach_home_period"]
          period_from?: string | null
          period_to?: string | null
          section_order?: string[]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          coach_id?: string
          collapsed?: string[]
          hidden?: string[]
          period?: Database["public"]["Enums"]["coach_home_period"]
          period_from?: string | null
          period_to?: string | null
          section_order?: string[]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coach_home_prefs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      coach_meal_shares: {
        Row: {
          client_id: string
          coach_meal_id: string
          created_at: string
          shared_by: string | null
          workspace_id: string
        }
        Insert: {
          client_id: string
          coach_meal_id: string
          created_at?: string
          shared_by?: string | null
          workspace_id: string
        }
        Update: {
          client_id?: string
          coach_meal_id?: string
          created_at?: string
          shared_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coach_meal_shares_workspace_id_coach_meal_id_fkey"
            columns: ["workspace_id", "coach_meal_id"]
            isOneToOne: false
            referencedRelation: "coach_meals"
            referencedColumns: ["workspace_id", "id"]
          },
          {
            foreignKeyName: "coach_meal_shares_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      coach_meals: {
        Row: {
          audience: string
          calories: number | null
          carbs_g: number | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          fat_g: number | null
          how_to: string
          id: string
          ingredients: string
          name: string
          photo_height: number | null
          photo_path: string | null
          photo_thumb_path: string | null
          photo_width: number | null
          protein_g: number | null
          shared_all_at: string | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          audience?: string
          calories?: number | null
          carbs_g?: number | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          fat_g?: number | null
          how_to?: string
          id?: string
          ingredients?: string
          name: string
          photo_height?: number | null
          photo_path?: string | null
          photo_thumb_path?: string | null
          photo_width?: number | null
          protein_g?: number | null
          shared_all_at?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          audience?: string
          calories?: number | null
          carbs_g?: number | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          fat_g?: number | null
          how_to?: string
          id?: string
          ingredients?: string
          name?: string
          photo_height?: number | null
          photo_path?: string | null
          photo_thumb_path?: string | null
          photo_width?: number | null
          protein_g?: number | null
          shared_all_at?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coach_meals_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      coach_notifications: {
        Row: {
          body_metric_id: string | null
          client_id: string
          created_at: string
          draft_id: string | null
          from_date: string | null
          goal_change_id: string | null
          id: string
          insight_id: string | null
          kind: string
          log_id: string | null
          measurement_id: string | null
          metric_key: string | null
          on_date: string | null
          plan_choice_id: string | null
          read_at: string | null
          recipient_id: string
          swap_name: string | null
          value: number | null
          workout_id: string | null
          workspace_id: string
        }
        Insert: {
          body_metric_id?: string | null
          client_id: string
          created_at?: string
          draft_id?: string | null
          from_date?: string | null
          goal_change_id?: string | null
          id?: string
          insight_id?: string | null
          kind: string
          log_id?: string | null
          measurement_id?: string | null
          metric_key?: string | null
          on_date?: string | null
          plan_choice_id?: string | null
          read_at?: string | null
          recipient_id: string
          swap_name?: string | null
          value?: number | null
          workout_id?: string | null
          workspace_id: string
        }
        Update: {
          body_metric_id?: string | null
          client_id?: string
          created_at?: string
          draft_id?: string | null
          from_date?: string | null
          goal_change_id?: string | null
          id?: string
          insight_id?: string | null
          kind?: string
          log_id?: string | null
          measurement_id?: string | null
          metric_key?: string | null
          on_date?: string | null
          plan_choice_id?: string | null
          read_at?: string | null
          recipient_id?: string
          swap_name?: string | null
          value?: number | null
          workout_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coach_notifications_body_metric_id_fkey"
            columns: ["body_metric_id"]
            isOneToOne: false
            referencedRelation: "body_metrics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_notifications_draft_id_fkey"
            columns: ["draft_id"]
            isOneToOne: false
            referencedRelation: "client_weekly_drafts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_notifications_goal_change_id_fkey"
            columns: ["goal_change_id"]
            isOneToOne: false
            referencedRelation: "nutrition_goal_changes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_notifications_insight_id_fkey"
            columns: ["insight_id"]
            isOneToOne: false
            referencedRelation: "client_insights"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_notifications_log_id_fkey"
            columns: ["log_id"]
            isOneToOne: false
            referencedRelation: "workout_logs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_notifications_measurement_id_fkey"
            columns: ["measurement_id"]
            isOneToOne: false
            referencedRelation: "body_measurements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_notifications_plan_choice_id_fkey"
            columns: ["plan_choice_id"]
            isOneToOne: false
            referencedRelation: "client_meal_plan_choices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_notifications_workout_id_fkey"
            columns: ["workout_id"]
            isOneToOne: false
            referencedRelation: "workouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coach_notifications_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      coach_passkeys: {
        Row: {
          created_at: string
          friendly_name: string
          passkey_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          friendly_name?: string
          passkey_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          friendly_name?: string
          passkey_id?: string
          user_id?: string
        }
        Relationships: []
      }
      coach_recovery_codes: {
        Row: {
          code_hash: string
          created_at: string
          id: number
          used_at: string | null
          user_id: string
        }
        Insert: {
          code_hash: string
          created_at?: string
          id?: never
          used_at?: string | null
          user_id: string
        }
        Update: {
          code_hash?: string
          created_at?: string
          id?: never
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      coach_secure_sessions: {
        Row: {
          auth_at: string
          created_at: string
          expires_at: string
          session_id: string
          user_id: string
          via: string
        }
        Insert: {
          auth_at: string
          created_at?: string
          expires_at: string
          session_id: string
          user_id: string
          via: string
        }
        Update: {
          auth_at?: string
          created_at?: string
          expires_at?: string
          session_id?: string
          user_id?: string
          via?: string
        }
        Relationships: []
      }
      coach_security: {
        Row: {
          codes_generated_at: string | null
          device_epoch: number
          epoch_at: string | null
          epoch_keep_session: string | null
          failed_attempts: number
          last_signin_at: string | null
          last_signin_method: string | null
          locked_until: string | null
          totp_factor_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          codes_generated_at?: string | null
          device_epoch?: number
          epoch_at?: string | null
          epoch_keep_session?: string | null
          failed_attempts?: number
          last_signin_at?: string | null
          last_signin_method?: string | null
          locked_until?: string | null
          totp_factor_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          codes_generated_at?: string | null
          device_epoch?: number
          epoch_at?: string | null
          epoch_keep_session?: string | null
          failed_attempts?: number
          last_signin_at?: string | null
          last_signin_method?: string | null
          locked_until?: string | null
          totp_factor_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      coach_security_events: {
        Row: {
          at: string
          details: Json
          id: number
          kind: string
          user_id: string
        }
        Insert: {
          at?: string
          details?: Json
          id?: never
          kind: string
          user_id: string
        }
        Update: {
          at?: string
          details?: Json
          id?: never
          kind?: string
          user_id?: string
        }
        Relationships: []
      }
      coach_signups: {
        Row: {
          attempts: number
          business_name: string
          code_hash: string
          completed_at: string | null
          country: string | null
          created_at: string
          decoy: boolean
          email: string
          expires_at: string
          first_name: string
          id: string
          last_name: string
          market: Database["public"]["Enums"]["billing_market"]
          normalised_email: string
          timezone: string | null
          user_id: string | null
          verified_at: string | null
          workspace_id: string | null
        }
        Insert: {
          attempts?: number
          business_name: string
          code_hash: string
          completed_at?: string | null
          country?: string | null
          created_at?: string
          decoy?: boolean
          email: string
          expires_at: string
          first_name: string
          id: string
          last_name?: string
          market: Database["public"]["Enums"]["billing_market"]
          normalised_email: string
          timezone?: string | null
          user_id?: string | null
          verified_at?: string | null
          workspace_id?: string | null
        }
        Update: {
          attempts?: number
          business_name?: string
          code_hash?: string
          completed_at?: string | null
          country?: string | null
          created_at?: string
          decoy?: boolean
          email?: string
          expires_at?: string
          first_name?: string
          id?: string
          last_name?: string
          market?: Database["public"]["Enums"]["billing_market"]
          normalised_email?: string
          timezone?: string | null
          user_id?: string | null
          verified_at?: string | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "coach_signups_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      coach_trusted_devices: {
        Row: {
          created_at: string
          device_epoch: number
          expires_at: string
          id: string
          label: string
          user_id: string
        }
        Insert: {
          created_at?: string
          device_epoch: number
          expires_at: string
          id?: string
          label?: string
          user_id: string
        }
        Update: {
          created_at?: string
          device_epoch?: number
          expires_at?: string
          id?: string
          label?: string
          user_id?: string
        }
        Relationships: []
      }
      coaching_features: {
        Row: {
          description: string
          icon_key: string
          id: string
          package_id: string
          position: number
          title: string
          workspace_id: string
        }
        Insert: {
          description?: string
          icon_key: string
          id?: string
          package_id: string
          position: number
          title: string
          workspace_id: string
        }
        Update: {
          description?: string
          icon_key?: string
          id?: string
          package_id?: string
          position?: number
          title?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coaching_features_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coaching_features_workspace_id_package_id_fkey"
            columns: ["workspace_id", "package_id"]
            isOneToOne: false
            referencedRelation: "coaching_packages"
            referencedColumns: ["workspace_id", "id"]
          },
        ]
      }
      coaching_packages: {
        Row: {
          emphasis: string
          icon_key: string
          id: string
          includes_label: string
          name: string
          position: number
          presentation_id: string
          subtitle: string
          workspace_id: string
        }
        Insert: {
          emphasis?: string
          icon_key: string
          id?: string
          includes_label?: string
          name: string
          position: number
          presentation_id: string
          subtitle?: string
          workspace_id: string
        }
        Update: {
          emphasis?: string
          icon_key?: string
          id?: string
          includes_label?: string
          name?: string
          position?: number
          presentation_id?: string
          subtitle?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coaching_packages_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coaching_packages_workspace_id_presentation_id_fkey"
            columns: ["workspace_id", "presentation_id"]
            isOneToOne: false
            referencedRelation: "coaching_presentations"
            referencedColumns: ["workspace_id", "id"]
          },
        ]
      }
      coaching_presentations: {
        Row: {
          accent: string
          brand_name: string
          contact_text: string
          contact_url: string | null
          created_at: string
          created_by: string | null
          cta_label: string
          currency: string
          deleted_at: string | null
          footer_title: string
          headline: string
          id: string
          logo_path: string | null
          revision: number
          status: string
          subheading: string
          updated_at: string
          use_coach_photo: boolean
          workspace_id: string
        }
        Insert: {
          accent?: string
          brand_name?: string
          contact_text?: string
          contact_url?: string | null
          created_at?: string
          created_by?: string | null
          cta_label?: string
          currency?: string
          deleted_at?: string | null
          footer_title?: string
          headline?: string
          id?: string
          logo_path?: string | null
          revision?: number
          status?: string
          subheading?: string
          updated_at?: string
          use_coach_photo?: boolean
          workspace_id: string
        }
        Update: {
          accent?: string
          brand_name?: string
          contact_text?: string
          contact_url?: string | null
          created_at?: string
          created_by?: string | null
          cta_label?: string
          currency?: string
          deleted_at?: string | null
          footer_title?: string
          headline?: string
          id?: string
          logo_path?: string | null
          revision?: number
          status?: string
          subheading?: string
          updated_at?: string
          use_coach_photo?: boolean
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coaching_presentations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      coaching_prices: {
        Row: {
          option_id: string
          package_id: string
          price_cents: number
          sessions_per_week: number
          workspace_id: string
        }
        Insert: {
          option_id: string
          package_id: string
          price_cents: number
          sessions_per_week: number
          workspace_id: string
        }
        Update: {
          option_id?: string
          package_id?: string
          price_cents?: number
          sessions_per_week?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coaching_prices_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coaching_prices_workspace_id_option_id_fkey"
            columns: ["workspace_id", "option_id"]
            isOneToOne: false
            referencedRelation: "coaching_training_options"
            referencedColumns: ["workspace_id", "id"]
          },
          {
            foreignKeyName: "coaching_prices_workspace_id_package_id_fkey"
            columns: ["workspace_id", "package_id"]
            isOneToOne: false
            referencedRelation: "coaching_packages"
            referencedColumns: ["workspace_id", "id"]
          },
        ]
      }
      coaching_training_options: {
        Row: {
          code: string
          id: string
          label: string
          people: number
          position: number
          presentation_id: string
          workspace_id: string
        }
        Insert: {
          code: string
          id?: string
          label: string
          people?: number
          position: number
          presentation_id: string
          workspace_id: string
        }
        Update: {
          code?: string
          id?: string
          label?: string
          people?: number
          position?: number
          presentation_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coaching_training_options_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coaching_training_options_workspace_id_presentation_id_fkey"
            columns: ["workspace_id", "presentation_id"]
            isOneToOne: false
            referencedRelation: "coaching_presentations"
            referencedColumns: ["workspace_id", "id"]
          },
        ]
      }
      communities: {
        Row: {
          activity_at: string
          created_at: string
          id: string
          is_default: boolean
          name: string
          workspace_id: string
        }
        Insert: {
          activity_at?: string
          created_at?: string
          id?: string
          is_default?: boolean
          name?: string
          workspace_id: string
        }
        Update: {
          activity_at?: string
          created_at?: string
          id?: string
          is_default?: boolean
          name?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "communities_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      community_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
          workspace_id: string
        }
        Insert: {
          blocked_id: string
          blocker_id?: string
          created_at?: string
          workspace_id: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_blocks_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      community_comments: {
        Row: {
          author_id: string
          body: string
          community_id: string
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          id: string
          mention_user_id: string | null
          parent_id: string | null
          post_id: string
          workspace_id: string
        }
        Insert: {
          author_id?: string
          body: string
          community_id: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          mention_user_id?: string | null
          parent_id?: string | null
          post_id: string
          workspace_id: string
        }
        Update: {
          author_id?: string
          body?: string
          community_id?: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          mention_user_id?: string | null
          parent_id?: string | null
          post_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "community_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_comments_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_comments_community_id_fkey"
            columns: ["community_id"]
            isOneToOne: false
            referencedRelation: "communities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_comments_mention_user_id_fkey"
            columns: ["mention_user_id"]
            isOneToOne: false
            referencedRelation: "community_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_comments_mention_user_id_fkey"
            columns: ["mention_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_comments_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "community_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_comments_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      community_members: {
        Row: {
          community_id: string
          joined_at: string
          removed_at: string | null
          removed_by: string | null
          role: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          community_id: string
          joined_at?: string
          removed_at?: string | null
          removed_by?: string | null
          role: string
          user_id: string
          workspace_id: string
        }
        Update: {
          community_id?: string
          joined_at?: string
          removed_at?: string | null
          removed_by?: string | null
          role?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_members_community_id_workspace_id_fkey"
            columns: ["community_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "communities"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "community_members_workspace_id_user_id_fkey"
            columns: ["workspace_id", "user_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
        ]
      }
      community_notifications: {
        Row: {
          actor_id: string | null
          comment_id: string | null
          community_id: string
          created_at: string
          id: string
          kind: string
          post_id: string | null
          read_at: string | null
          recipient_id: string
          report_id: string | null
          workspace_id: string
        }
        Insert: {
          actor_id?: string | null
          comment_id?: string | null
          community_id: string
          created_at?: string
          id?: string
          kind: string
          post_id?: string | null
          read_at?: string | null
          recipient_id: string
          report_id?: string | null
          workspace_id: string
        }
        Update: {
          actor_id?: string | null
          comment_id?: string | null
          community_id?: string
          created_at?: string
          id?: string
          kind?: string
          post_id?: string | null
          read_at?: string | null
          recipient_id?: string
          report_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_notifications_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "community_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_notifications_community_id_fkey"
            columns: ["community_id"]
            isOneToOne: false
            referencedRelation: "communities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_notifications_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_notifications_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "community_reports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_notifications_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      community_post_images: {
        Row: {
          height: number
          id: string
          path: string
          position: number
          post_id: string
          thumb_path: string
          width: number
          workspace_id: string
        }
        Insert: {
          height: number
          id?: string
          path: string
          position: number
          post_id: string
          thumb_path: string
          width: number
          workspace_id: string
        }
        Update: {
          height?: number
          id?: string
          path?: string
          position?: number
          post_id?: string
          thumb_path?: string
          width?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_post_images_post_id_workspace_id_fkey"
            columns: ["post_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      community_posts: {
        Row: {
          author_id: string
          body: string
          card: Json | null
          community_id: string
          created_at: string
          id: string
          image_count: number
          pinned_at: string | null
          pinned_by: string | null
          workspace_id: string
        }
        Insert: {
          author_id: string
          body?: string
          card?: Json | null
          community_id: string
          created_at?: string
          id?: string
          image_count?: number
          pinned_at?: string | null
          pinned_by?: string | null
          workspace_id: string
        }
        Update: {
          author_id?: string
          body?: string
          card?: Json | null
          community_id?: string
          created_at?: string
          id?: string
          image_count?: number
          pinned_at?: string | null
          pinned_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "community_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_posts_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_posts_community_id_workspace_id_fkey"
            columns: ["community_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "communities"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      community_reactions: {
        Row: {
          comment_id: string | null
          community_id: string
          created_at: string
          id: string
          post_id: string
          reaction: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          comment_id?: string | null
          community_id: string
          created_at?: string
          id?: string
          post_id: string
          reaction: string
          user_id?: string
          workspace_id: string
        }
        Update: {
          comment_id?: string | null
          community_id?: string
          created_at?: string
          id?: string
          post_id?: string
          reaction?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_reactions_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "community_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_reactions_community_id_fkey"
            columns: ["community_id"]
            isOneToOne: false
            referencedRelation: "communities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_reactions_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "community_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_reactions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      community_recipes: {
        Row: {
          author_id: string
          categories: string[] | null
          community_id: string
          cook_minutes: number | null
          cooked_weight_g: number | null
          description: string | null
          fingerprint: string
          how_to: string | null
          how_to_marks: Json | null
          id: string
          ingredients: Json | null
          name: string | null
          numbers: Json | null
          photo_height: number | null
          photo_path: string | null
          photo_thumb_path: string | null
          photo_width: number | null
          post_id: string
          prep_minutes: number | null
          recipe_id: string
          shared_at: string
          source_updated_at: string
          stop_reason: string | null
          stopped_at: string | null
          stopped_by: string | null
          updated_at: string
          workspace_id: string
          yield_servings: number | null
        }
        Insert: {
          author_id: string
          categories?: string[] | null
          community_id: string
          cook_minutes?: number | null
          cooked_weight_g?: number | null
          description?: string | null
          fingerprint: string
          how_to?: string | null
          how_to_marks?: Json | null
          id?: string
          ingredients?: Json | null
          name?: string | null
          numbers?: Json | null
          photo_height?: number | null
          photo_path?: string | null
          photo_thumb_path?: string | null
          photo_width?: number | null
          post_id: string
          prep_minutes?: number | null
          recipe_id: string
          shared_at?: string
          source_updated_at: string
          stop_reason?: string | null
          stopped_at?: string | null
          stopped_by?: string | null
          updated_at?: string
          workspace_id: string
          yield_servings?: number | null
        }
        Update: {
          author_id?: string
          categories?: string[] | null
          community_id?: string
          cook_minutes?: number | null
          cooked_weight_g?: number | null
          description?: string | null
          fingerprint?: string
          how_to?: string | null
          how_to_marks?: Json | null
          id?: string
          ingredients?: Json | null
          name?: string | null
          numbers?: Json | null
          photo_height?: number | null
          photo_path?: string | null
          photo_thumb_path?: string | null
          photo_width?: number | null
          post_id?: string
          prep_minutes?: number | null
          recipe_id?: string
          shared_at?: string
          source_updated_at?: string
          stop_reason?: string | null
          stopped_at?: string | null
          stopped_by?: string | null
          updated_at?: string
          workspace_id?: string
          yield_servings?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "community_recipes_community_id_author_id_fkey"
            columns: ["community_id", "author_id"]
            isOneToOne: false
            referencedRelation: "community_members"
            referencedColumns: ["community_id", "user_id"]
          },
          {
            foreignKeyName: "community_recipes_community_id_workspace_id_fkey"
            columns: ["community_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "communities"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "community_recipes_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "recipes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_recipes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      community_reports: {
        Row: {
          comment_id: string | null
          community_id: string
          created_at: string
          id: string
          note: string
          post_id: string | null
          reason: string
          reporter_id: string | null
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
          share_id: string | null
          target_author_id: string | null
          target_body: string
          target_image_count: number
          target_kind: string
          workspace_id: string
        }
        Insert: {
          comment_id?: string | null
          community_id: string
          created_at?: string
          id?: string
          note?: string
          post_id?: string | null
          reason: string
          reporter_id?: string | null
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          share_id?: string | null
          target_author_id?: string | null
          target_body?: string
          target_image_count?: number
          target_kind: string
          workspace_id: string
        }
        Update: {
          comment_id?: string | null
          community_id?: string
          created_at?: string
          id?: string
          note?: string
          post_id?: string | null
          reason?: string
          reporter_id?: string | null
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          share_id?: string | null
          target_author_id?: string | null
          target_body?: string
          target_image_count?: number
          target_kind?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_reports_comment_id_fkey"
            columns: ["comment_id"]
            isOneToOne: false
            referencedRelation: "community_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_reports_community_id_fkey"
            columns: ["community_id"]
            isOneToOne: false
            referencedRelation: "communities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_reports_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_reports_share_id_fkey"
            columns: ["share_id"]
            isOneToOne: false
            referencedRelation: "community_recipes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_reports_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_reads: {
        Row: {
          conversation_id: string
          last_read_at: string
          user_id: string
        }
        Insert: {
          conversation_id: string
          last_read_at?: string
          user_id: string
        }
        Update: {
          conversation_id?: string
          last_read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_reads_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          client_id: string
          created_at: string
          id: string
          last_message_at: string | null
          workspace_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          id?: string
          last_message_at?: string | null
          workspace_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          id?: string
          last_message_at?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      corrective_exercise_muscles: {
        Row: {
          corrective_id: string
          muscle_id: string
          side: string
          workspace_id: string
        }
        Insert: {
          corrective_id: string
          muscle_id: string
          side: string
          workspace_id: string
        }
        Update: {
          corrective_id?: string
          muscle_id?: string
          side?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "corrective_exercise_muscles_corrective_id_workspace_id_fkey"
            columns: ["corrective_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "corrective_exercises"
            referencedColumns: ["id", "workspace_id"]
          },
        ]
      }
      corrective_exercises: {
        Row: {
          created_at: string
          created_by: string | null
          default_reps: number | null
          default_seconds: number | null
          default_sets: number
          direction: string
          each_side: boolean
          exercise_id: string
          id: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          default_reps?: number | null
          default_seconds?: number | null
          default_sets?: number
          direction: string
          each_side?: boolean
          exercise_id: string
          id?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          default_reps?: number | null
          default_seconds?: number | null
          default_sets?: number
          direction?: string
          each_side?: boolean
          exercise_id?: string
          id?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "corrective_exercises_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "corrective_exercises_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_metrics: {
        Row: {
          archived_at: string | null
          client_id: string | null
          created_at: string
          created_by: string | null
          created_by_role: string
          decimals: number
          id: string
          kind: string
          max: number
          metric_group: string
          min: number
          name: string
          unit_label: string
          workspace_id: string
        }
        Insert: {
          archived_at?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          created_by_role?: string
          decimals?: number
          id?: string
          kind?: string
          max: number
          metric_group?: string
          min: number
          name: string
          unit_label?: string
          workspace_id: string
        }
        Update: {
          archived_at?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          created_by_role?: string
          decimals?: number
          id?: string
          kind?: string
          max?: number
          metric_group?: string
          min?: number
          name?: string
          unit_label?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "custom_metrics_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      exercise_favorites: {
        Row: {
          coach_id: string
          created_at: string | null
          exercise_id: string
        }
        Insert: {
          coach_id?: string
          created_at?: string | null
          exercise_id: string
        }
        Update: {
          coach_id?: string
          created_at?: string | null
          exercise_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "exercise_favorites_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      exercise_overrides: {
        Row: {
          coach_notes: string | null
          end_photo_path: string | null
          end_thumb_path: string | null
          exercise_id: string
          primary_muscles: string[] | null
          secondary_muscles: string[] | null
          start_photo_path: string | null
          start_thumb_path: string | null
          updated_at: string | null
          workspace_id: string
          youtube_url: string | null
        }
        Insert: {
          coach_notes?: string | null
          end_photo_path?: string | null
          end_thumb_path?: string | null
          exercise_id: string
          primary_muscles?: string[] | null
          secondary_muscles?: string[] | null
          start_photo_path?: string | null
          start_thumb_path?: string | null
          updated_at?: string | null
          workspace_id: string
          youtube_url?: string | null
        }
        Update: {
          coach_notes?: string | null
          end_photo_path?: string | null
          end_thumb_path?: string | null
          exercise_id?: string
          primary_muscles?: string[] | null
          secondary_muscles?: string[] | null
          start_photo_path?: string | null
          start_thumb_path?: string | null
          updated_at?: string | null
          workspace_id?: string
          youtube_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "exercise_overrides_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_overrides_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      exercise_prefs: {
        Row: {
          each_side: boolean
          exercise_id: string
          tracking_type: Database["public"]["Enums"]["tracking_type"] | null
          updated_at: string
          weight_per_side: boolean
          workspace_id: string
        }
        Insert: {
          each_side?: boolean
          exercise_id: string
          tracking_type?: Database["public"]["Enums"]["tracking_type"] | null
          updated_at?: string
          weight_per_side?: boolean
          workspace_id: string
        }
        Update: {
          each_side?: boolean
          exercise_id?: string
          tracking_type?: Database["public"]["Enums"]["tracking_type"] | null
          updated_at?: string
          weight_per_side?: boolean
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "exercise_prefs_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "exercise_prefs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      exercises: {
        Row: {
          category: string | null
          created_at: string | null
          created_by: string | null
          default_rows: number | null
          equipment: string | null
          external_id: string | null
          id: string
          image_paths: string[]
          instructions: string[]
          name: string
          per_side: string | null
          primary_muscles: string[]
          secondary_muscles: string[]
          source: string
          tracking_type: Database["public"]["Enums"]["tracking_type"]
          tracking_type_v2: Database["public"]["Enums"]["tracking_type"] | null
          workspace_id: string | null
          youtube_url: string | null
        }
        Insert: {
          category?: string | null
          created_at?: string | null
          created_by?: string | null
          default_rows?: number | null
          equipment?: string | null
          external_id?: string | null
          id?: string
          image_paths?: string[]
          instructions?: string[]
          name: string
          per_side?: string | null
          primary_muscles?: string[]
          secondary_muscles?: string[]
          source: string
          tracking_type: Database["public"]["Enums"]["tracking_type"]
          tracking_type_v2?: Database["public"]["Enums"]["tracking_type"] | null
          workspace_id?: string | null
          youtube_url?: string | null
        }
        Update: {
          category?: string | null
          created_at?: string | null
          created_by?: string | null
          default_rows?: number | null
          equipment?: string | null
          external_id?: string | null
          id?: string
          image_paths?: string[]
          instructions?: string[]
          name?: string
          per_side?: string | null
          primary_muscles?: string[]
          secondary_muscles?: string[]
          source?: string
          tracking_type?: Database["public"]["Enums"]["tracking_type"]
          tracking_type_v2?: Database["public"]["Enums"]["tracking_type"] | null
          workspace_id?: string | null
          youtube_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "exercises_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      food_aliases: {
        Row: {
          alias: string
          created_at: string
          food_id: string
          id: string
          lang: string
          norm: string | null
        }
        Insert: {
          alias: string
          created_at?: string
          food_id: string
          id?: string
          lang: string
          norm?: string | null
        }
        Update: {
          alias?: string
          created_at?: string
          food_id?: string
          id?: string
          lang?: string
          norm?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "food_aliases_food_id_fkey"
            columns: ["food_id"]
            isOneToOne: false
            referencedRelation: "foods"
            referencedColumns: ["id"]
          },
        ]
      }
      food_favourites: {
        Row: {
          created_at: string
          food_id: string
          quantity: number
          serving_label: string
          user_id: string
        }
        Insert: {
          created_at?: string
          food_id: string
          quantity: number
          serving_label: string
          user_id: string
        }
        Update: {
          created_at?: string
          food_id?: string
          quantity?: number
          serving_label?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "food_favourites_food_id_fkey"
            columns: ["food_id"]
            isOneToOne: false
            referencedRelation: "foods"
            referencedColumns: ["id"]
          },
        ]
      }
      food_region_prefs: {
        Row: {
          regions: string[]
          updated_at: string
          user_id: string
        }
        Insert: {
          regions: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          regions?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      food_search_cache: {
        Row: {
          fetched_at: string
          page: number
          q: string
          response: Json
        }
        Insert: {
          fetched_at?: string
          page: number
          q: string
          response: Json
        }
        Update: {
          fetched_at?: string
          page?: number
          q?: string
          response?: Json
        }
        Relationships: []
      }
      food_versions: {
        Row: {
          brand: string | null
          carbs_g: number
          created_at: string
          created_by: string | null
          fat_g: number
          fiber_g: number | null
          food_id: string
          id: string
          kcal: number
          license: string | null
          micros: Json
          name: string
          protein_g: number
          sat_fat_g: number | null
          servings: Json
          sodium_mg: number | null
          source_fetched_at: string | null
          sugar_g: number | null
        }
        Insert: {
          brand?: string | null
          carbs_g: number
          created_at?: string
          created_by?: string | null
          fat_g: number
          fiber_g?: number | null
          food_id: string
          id?: string
          kcal: number
          license?: string | null
          micros?: Json
          name: string
          protein_g: number
          sat_fat_g?: number | null
          servings?: Json
          sodium_mg?: number | null
          source_fetched_at?: string | null
          sugar_g?: number | null
        }
        Update: {
          brand?: string | null
          carbs_g?: number
          created_at?: string
          created_by?: string | null
          fat_g?: number
          fiber_g?: number | null
          food_id?: string
          id?: string
          kcal?: number
          license?: string | null
          micros?: Json
          name?: string
          protein_g?: number
          sat_fat_g?: number | null
          servings?: Json
          sodium_mg?: number | null
          source_fetched_at?: string | null
          sugar_g?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "food_versions_food_id_fkey"
            columns: ["food_id"]
            isOneToOne: false
            referencedRelation: "foods"
            referencedColumns: ["id"]
          },
        ]
      }
      foods: {
        Row: {
          barcode: string | null
          brand: string | null
          created_at: string
          current_version_id: string | null
          deleted_at: string | null
          id: string
          kind: string
          name: string
          name_norm: string | null
          owner_id: string | null
          owner_role: string | null
          regions: string[] | null
          source_id: string | null
          workspace_id: string | null
        }
        Insert: {
          barcode?: string | null
          brand?: string | null
          created_at?: string
          current_version_id?: string | null
          deleted_at?: string | null
          id?: string
          kind: string
          name: string
          name_norm?: string | null
          owner_id?: string | null
          owner_role?: string | null
          regions?: string[] | null
          source_id?: string | null
          workspace_id?: string | null
        }
        Update: {
          barcode?: string | null
          brand?: string | null
          created_at?: string
          current_version_id?: string | null
          deleted_at?: string | null
          id?: string
          kind?: string
          name?: string
          name_norm?: string | null
          owner_id?: string | null
          owner_role?: string | null
          regions?: string[] | null
          source_id?: string | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "foods_current_version_fk"
            columns: ["current_version_id"]
            isOneToOne: false
            referencedRelation: "food_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "foods_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      form_pins: {
        Row: {
          coach_id: string
          created_at: string
          position: number
          template_id: string
          workspace_id: string
        }
        Insert: {
          coach_id?: string
          created_at?: string
          position?: number
          template_id: string
          workspace_id: string
        }
        Update: {
          coach_id?: string
          created_at?: string
          position?: number
          template_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "form_pins_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "form_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "form_pins_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      form_templates: {
        Row: {
          created_at: string
          created_by: string | null
          doc: Json
          id: string
          name: string
          ready_made: boolean
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          doc: Json
          id?: string
          name: string
          ready_made?: boolean
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          doc?: Json
          id?: string
          name?: string
          ready_made?: boolean
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "form_templates_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      group_chat_members: {
        Row: {
          added_by: string | null
          group_id: string
          joined_at: string
          muted_until: string | null
          removed_at: string | null
          removed_by: string | null
          role: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          added_by?: string | null
          group_id: string
          joined_at?: string
          muted_until?: string | null
          removed_at?: string | null
          removed_by?: string | null
          role?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          added_by?: string | null
          group_id?: string
          joined_at?: string
          muted_until?: string | null
          removed_at?: string | null
          removed_by?: string | null
          role?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_chat_members_group_fk"
            columns: ["group_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "group_chats"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "group_chat_members_member_fk"
            columns: ["workspace_id", "user_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
          {
            foreignKeyName: "group_chat_members_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      group_chat_reads: {
        Row: {
          group_id: string
          last_read_at: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          group_id: string
          last_read_at?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          group_id?: string
          last_read_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_chat_reads_group_fk"
            columns: ["group_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "group_chats"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "group_chat_reads_member_fk"
            columns: ["workspace_id", "user_id"]
            isOneToOne: false
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
          {
            foreignKeyName: "group_chat_reads_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      group_chats: {
        Row: {
          archived_at: string | null
          created_at: string
          created_by: string | null
          icon_path: string | null
          id: string
          last_message_at: string | null
          name: string
          workspace_id: string
        }
        Insert: {
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          icon_path?: string | null
          id?: string
          last_message_at?: string | null
          name: string
          workspace_id: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          icon_path?: string | null
          id?: string
          last_message_at?: string | null
          name?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_chats_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      group_message_reactions: {
        Row: {
          group_id: string
          id: string
          message_id: string
          reaction: string | null
          updated_at: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          group_id: string
          id?: string
          message_id: string
          reaction?: string | null
          updated_at?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          group_id?: string
          id?: string
          message_id?: string
          reaction?: string | null
          updated_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_message_reactions_group_fk"
            columns: ["group_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "group_chats"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "group_message_reactions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "group_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_message_reactions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      group_messages: {
        Row: {
          body: string
          client_msg_id: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          edited_at: string | null
          group_id: string
          id: string
          image_paths: string[]
          images_expired_at: string | null
          mentions: string[]
          reply_to_id: string | null
          sender_id: string
          workspace_id: string
        }
        Insert: {
          body?: string
          client_msg_id?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          edited_at?: string | null
          group_id: string
          id?: string
          image_paths?: string[]
          images_expired_at?: string | null
          mentions?: string[]
          reply_to_id?: string | null
          sender_id?: string
          workspace_id: string
        }
        Update: {
          body?: string
          client_msg_id?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          edited_at?: string | null
          group_id?: string
          id?: string
          image_paths?: string[]
          images_expired_at?: string | null
          mentions?: string[]
          reply_to_id?: string | null
          sender_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_messages_group_fk"
            columns: ["group_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "group_chats"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "group_messages_reply_to_id_fkey"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "group_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_messages_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      health_checks: {
        Row: {
          baseline: number | null
          check_key: string
          detail: Json
          id: number
          manual: boolean
          run_at: string
          status: string
          value: number | null
        }
        Insert: {
          baseline?: number | null
          check_key: string
          detail?: Json
          id?: never
          manual?: boolean
          run_at: string
          status: string
          value?: number | null
        }
        Update: {
          baseline?: number | null
          check_key?: string
          detail?: Json
          id?: never
          manual?: boolean
          run_at?: string
          status?: string
          value?: number | null
        }
        Relationships: []
      }
      hidden_food_items: {
        Row: {
          hidden_at: string
          item_key: string
          kind: string
          user_id: string
        }
        Insert: {
          hidden_at?: string
          item_key: string
          kind: string
          user_id: string
        }
        Update: {
          hidden_at?: string
          item_key?: string
          kind?: string
          user_id?: string
        }
        Relationships: []
      }
      live_sync_tombstones: {
        Row: {
          assignment_id: string
          created_at: string
          planned_on: string
          source_workout_id: string
          workspace_id: string
        }
        Insert: {
          assignment_id: string
          created_at?: string
          planned_on: string
          source_workout_id: string
          workspace_id: string
        }
        Update: {
          assignment_id?: string
          created_at?: string
          planned_on?: string
          source_workout_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_sync_tombstones_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "program_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "live_sync_tombstones_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      log_blocks: {
        Row: {
          amrap_name: string | null
          amrap_rounds: number | null
          amrap_seconds: number | null
          amrap_state: Json | null
          client_id: string
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["block_kind"]
          log_id: string
          picked_exercise_id: string | null
          position: number
          section_id: string | null
          section_name: string | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          amrap_name?: string | null
          amrap_rounds?: number | null
          amrap_seconds?: number | null
          amrap_state?: Json | null
          client_id: string
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["block_kind"]
          log_id: string
          picked_exercise_id?: string | null
          position: number
          section_id?: string | null
          section_name?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          amrap_name?: string | null
          amrap_rounds?: number | null
          amrap_seconds?: number | null
          amrap_state?: Json | null
          client_id?: string
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["block_kind"]
          log_id?: string
          picked_exercise_id?: string | null
          position?: number
          section_id?: string | null
          section_name?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "log_blocks_log_id_fkey"
            columns: ["log_id"]
            isOneToOne: false
            referencedRelation: "workout_logs"
            referencedColumns: ["id"]
          },
        ]
      }
      log_exercises: {
        Row: {
          block_id: string
          client_id: string
          created_at: string
          each_side: boolean
          exercise_id: string
          id: string
          log_id: string
          note: string | null
          planned_workout_exercise_id: string | null
          position: number
          substitute_id: string | null
          substitute_options: Json
          swapped_from: Json | null
          swapped_from_exercise_id: string | null
          tempo: string | null
          tracking_type: Database["public"]["Enums"]["tracking_type"] | null
          updated_at: string
          weight_per_side: boolean
          workspace_id: string
        }
        Insert: {
          block_id: string
          client_id: string
          created_at?: string
          each_side?: boolean
          exercise_id: string
          id?: string
          log_id: string
          note?: string | null
          planned_workout_exercise_id?: string | null
          position: number
          substitute_id?: string | null
          substitute_options?: Json
          swapped_from?: Json | null
          swapped_from_exercise_id?: string | null
          tempo?: string | null
          tracking_type?: Database["public"]["Enums"]["tracking_type"] | null
          updated_at?: string
          weight_per_side?: boolean
          workspace_id: string
        }
        Update: {
          block_id?: string
          client_id?: string
          created_at?: string
          each_side?: boolean
          exercise_id?: string
          id?: string
          log_id?: string
          note?: string | null
          planned_workout_exercise_id?: string | null
          position?: number
          substitute_id?: string | null
          substitute_options?: Json
          swapped_from?: Json | null
          swapped_from_exercise_id?: string | null
          tempo?: string | null
          tracking_type?: Database["public"]["Enums"]["tracking_type"] | null
          updated_at?: string
          weight_per_side?: boolean
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "log_exercises_block_id_fkey"
            columns: ["block_id"]
            isOneToOne: false
            referencedRelation: "log_blocks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "log_exercises_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "log_exercises_swapped_from_exercise_id_fkey"
            columns: ["swapped_from_exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      log_sets: {
        Row: {
          actual_distance_m: number | null
          actual_duration_s: number | null
          actual_incline_pct: number | null
          actual_level: number | null
          actual_reps: number | null
          actual_weight_kg: number | null
          client_id: string
          completed_at: string | null
          created_at: string
          id: string
          log_exercise_id: string
          log_id: string
          position: number
          rest_seconds: number | null
          set_type: Database["public"]["Enums"]["set_type"]
          target_distance_m: number | null
          target_duration_s: number | null
          target_incline_pct: number | null
          target_level: number | null
          target_reps_max: number | null
          target_reps_min: number | null
          target_weight_kg: number | null
          to_failure: boolean
          updated_at: string
          workspace_id: string
        }
        Insert: {
          actual_distance_m?: number | null
          actual_duration_s?: number | null
          actual_incline_pct?: number | null
          actual_level?: number | null
          actual_reps?: number | null
          actual_weight_kg?: number | null
          client_id: string
          completed_at?: string | null
          created_at?: string
          id?: string
          log_exercise_id: string
          log_id: string
          position: number
          rest_seconds?: number | null
          set_type?: Database["public"]["Enums"]["set_type"]
          target_distance_m?: number | null
          target_duration_s?: number | null
          target_incline_pct?: number | null
          target_level?: number | null
          target_reps_max?: number | null
          target_reps_min?: number | null
          target_weight_kg?: number | null
          to_failure?: boolean
          updated_at?: string
          workspace_id: string
        }
        Update: {
          actual_distance_m?: number | null
          actual_duration_s?: number | null
          actual_incline_pct?: number | null
          actual_level?: number | null
          actual_reps?: number | null
          actual_weight_kg?: number | null
          client_id?: string
          completed_at?: string | null
          created_at?: string
          id?: string
          log_exercise_id?: string
          log_id?: string
          position?: number
          rest_seconds?: number | null
          set_type?: Database["public"]["Enums"]["set_type"]
          target_distance_m?: number | null
          target_duration_s?: number | null
          target_incline_pct?: number | null
          target_level?: number | null
          target_reps_max?: number | null
          target_reps_min?: number | null
          target_weight_kg?: number | null
          to_failure?: boolean
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "log_sets_log_exercise_id_fkey"
            columns: ["log_exercise_id"]
            isOneToOne: false
            referencedRelation: "log_exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      meal_items: {
        Row: {
          added_sugar_g: number | null
          brand: string | null
          carbs_g: number
          client_id: string
          client_key: string | null
          created_at: string
          fat_g: number
          fiber_g: number | null
          food_version_id: string | null
          grams: number
          id: string
          kcal: number
          meal_id: string
          name: string
          position: number
          protein_g: number
          quantity: number
          recipe_version_id: string | null
          sat_fat_g: number | null
          serving_label: string
          sodium_mg: number | null
          sugar_g: number | null
          workspace_id: string
        }
        Insert: {
          added_sugar_g?: number | null
          brand?: string | null
          carbs_g: number
          client_id: string
          client_key?: string | null
          created_at?: string
          fat_g: number
          fiber_g?: number | null
          food_version_id?: string | null
          grams: number
          id?: string
          kcal: number
          meal_id: string
          name: string
          position?: number
          protein_g: number
          quantity: number
          recipe_version_id?: string | null
          sat_fat_g?: number | null
          serving_label: string
          sodium_mg?: number | null
          sugar_g?: number | null
          workspace_id: string
        }
        Update: {
          added_sugar_g?: number | null
          brand?: string | null
          carbs_g?: number
          client_id?: string
          client_key?: string | null
          created_at?: string
          fat_g?: number
          fiber_g?: number | null
          food_version_id?: string | null
          grams?: number
          id?: string
          kcal?: number
          meal_id?: string
          name?: string
          position?: number
          protein_g?: number
          quantity?: number
          recipe_version_id?: string | null
          sat_fat_g?: number | null
          serving_label?: string
          sodium_mg?: number | null
          sugar_g?: number | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "meal_items_food_version_id_fkey"
            columns: ["food_version_id"]
            isOneToOne: false
            referencedRelation: "food_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meal_items_meal_id_fkey"
            columns: ["meal_id"]
            isOneToOne: false
            referencedRelation: "meals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meal_items_recipe_version_fk"
            columns: ["recipe_version_id"]
            isOneToOne: false
            referencedRelation: "recipe_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meal_items_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      meal_plan_items: {
        Row: {
          alt_group: number | null
          brand: string | null
          carbs_g: number
          coach_meal_id: string | null
          day: number
          fat_g: number
          fiber_g: number | null
          food_version_id: string | null
          grams: number | null
          id: string
          kcal: number
          kind: string
          name: string
          position: number
          protein_g: number
          quantity: number | null
          recipe_version_id: string | null
          serving_label: string | null
          slot: string
          version_id: string
          week: number
          workspace_id: string
        }
        Insert: {
          alt_group?: number | null
          brand?: string | null
          carbs_g: number
          coach_meal_id?: string | null
          day: number
          fat_g: number
          fiber_g?: number | null
          food_version_id?: string | null
          grams?: number | null
          id?: string
          kcal: number
          kind: string
          name: string
          position: number
          protein_g: number
          quantity?: number | null
          recipe_version_id?: string | null
          serving_label?: string | null
          slot: string
          version_id: string
          week: number
          workspace_id: string
        }
        Update: {
          alt_group?: number | null
          brand?: string | null
          carbs_g?: number
          coach_meal_id?: string | null
          day?: number
          fat_g?: number
          fiber_g?: number | null
          food_version_id?: string | null
          grams?: number | null
          id?: string
          kcal?: number
          kind?: string
          name?: string
          position?: number
          protein_g?: number
          quantity?: number | null
          recipe_version_id?: string | null
          serving_label?: string | null
          slot?: string
          version_id?: string
          week?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "meal_plan_items_food_version_id_fkey"
            columns: ["food_version_id"]
            isOneToOne: false
            referencedRelation: "food_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meal_plan_items_recipe_version_id_fkey"
            columns: ["recipe_version_id"]
            isOneToOne: false
            referencedRelation: "recipe_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meal_plan_items_workspace_id_version_id_fkey"
            columns: ["workspace_id", "version_id"]
            isOneToOne: false
            referencedRelation: "meal_plan_versions"
            referencedColumns: ["workspace_id", "id"]
          },
        ]
      }
      meal_plan_version_day_targets: {
        Row: {
          created_at: string
          targets: Json
          version_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          targets: Json
          version_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          targets?: Json
          version_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "meal_plan_version_day_targets_workspace_id_version_id_fkey"
            columns: ["workspace_id", "version_id"]
            isOneToOne: false
            referencedRelation: "meal_plan_versions"
            referencedColumns: ["workspace_id", "id"]
          },
        ]
      }
      meal_plan_versions: {
        Row: {
          created_at: string
          created_by: string | null
          cycle_weeks: number
          id: string
          plan_id: string
          totals: Json
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          cycle_weeks: number
          id?: string
          plan_id: string
          totals?: Json
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          cycle_weeks?: number
          id?: string
          plan_id?: string
          totals?: Json
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "meal_plan_versions_workspace_id_plan_id_fkey"
            columns: ["workspace_id", "plan_id"]
            isOneToOne: false
            referencedRelation: "meal_plans"
            referencedColumns: ["workspace_id", "id"]
          },
        ]
      }
      meal_plans: {
        Row: {
          archived_at: string | null
          created_at: string
          created_by: string | null
          current_version_id: string | null
          cycle_weeks: number
          id: string
          name: string
          note: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          current_version_id?: string | null
          cycle_weeks: number
          id?: string
          name: string
          note?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          current_version_id?: string | null
          cycle_weeks?: number
          id?: string
          name?: string
          note?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "meal_plans_current_version_fk"
            columns: ["current_version_id"]
            isOneToOne: false
            referencedRelation: "meal_plan_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meal_plans_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      meals: {
        Row: {
          added_sugar_g: number | null
          calories: number | null
          carbs_g: number | null
          client_id: string
          coach_meal_id: string | null
          created_at: string
          eaten_at: string
          eaten_on: string
          fat_g: number | null
          fiber_g: number | null
          id: string
          meal_type: string | null
          name: string | null
          note: string
          photo_height: number | null
          photo_path: string | null
          photo_thumb_path: string | null
          photo_width: number | null
          plan_assignment_id: string | null
          plan_item_id: string | null
          protein_g: number | null
          sat_fat_g: number | null
          sodium_mg: number | null
          sugar_g: number | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          added_sugar_g?: number | null
          calories?: number | null
          carbs_g?: number | null
          client_id?: string
          coach_meal_id?: string | null
          created_at?: string
          eaten_at?: string
          eaten_on: string
          fat_g?: number | null
          fiber_g?: number | null
          id?: string
          meal_type?: string | null
          name?: string | null
          note?: string
          photo_height?: number | null
          photo_path?: string | null
          photo_thumb_path?: string | null
          photo_width?: number | null
          plan_assignment_id?: string | null
          plan_item_id?: string | null
          protein_g?: number | null
          sat_fat_g?: number | null
          sodium_mg?: number | null
          sugar_g?: number | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          added_sugar_g?: number | null
          calories?: number | null
          carbs_g?: number | null
          client_id?: string
          coach_meal_id?: string | null
          created_at?: string
          eaten_at?: string
          eaten_on?: string
          fat_g?: number | null
          fiber_g?: number | null
          id?: string
          meal_type?: string | null
          name?: string | null
          note?: string
          photo_height?: number | null
          photo_path?: string | null
          photo_thumb_path?: string | null
          photo_width?: number | null
          plan_assignment_id?: string | null
          plan_item_id?: string | null
          protein_g?: number | null
          sat_fat_g?: number | null
          sodium_mg?: number | null
          sugar_g?: number | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "meals_coach_meal_fk"
            columns: ["workspace_id", "coach_meal_id"]
            isOneToOne: false
            referencedRelation: "coach_meals"
            referencedColumns: ["workspace_id", "id"]
          },
          {
            foreignKeyName: "meals_plan_assignment_fk"
            columns: ["plan_assignment_id"]
            isOneToOne: false
            referencedRelation: "client_meal_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meals_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      message_reactions: {
        Row: {
          conversation_id: string
          id: string
          message_id: string
          reaction: string | null
          updated_at: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          conversation_id: string
          id?: string
          message_id: string
          reaction?: string | null
          updated_at?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          conversation_id?: string
          id?: string
          message_id?: string
          reaction?: string | null
          updated_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_reactions_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_reactions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_reactions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          body: string
          broadcast_label: boolean
          client_msg_id: string
          conversation_id: string
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          id: string
          image_paths: string[]
          reply_to_id: string | null
          sender_id: string
          workspace_id: string
        }
        Insert: {
          body?: string
          broadcast_label?: boolean
          client_msg_id?: string
          conversation_id: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          image_paths?: string[]
          reply_to_id?: string | null
          sender_id?: string
          workspace_id: string
        }
        Update: {
          body?: string
          broadcast_label?: boolean
          client_msg_id?: string
          conversation_id?: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          image_paths?: string[]
          reply_to_id?: string | null
          sender_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_reply_to_id_fkey"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      metric_layouts: {
        Row: {
          client_id: string | null
          hidden: string[]
          id: string
          tile_order: string[]
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          client_id?: string | null
          hidden?: string[]
          id?: string
          tile_order?: string[]
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          client_id?: string | null
          hidden?: string[]
          id?: string
          tile_order?: string[]
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "metric_layouts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_prefs: {
        Row: {
          disabled: string[]
          quiet_enabled: boolean
          quiet_end: string
          quiet_start: string
          reminder_time: string
          updated_at: string
          user_id: string
        }
        Insert: {
          disabled?: string[]
          quiet_enabled?: boolean
          quiet_end?: string
          quiet_start?: string
          reminder_time?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          disabled?: string[]
          quiet_enabled?: boolean
          quiet_end?: string
          quiet_start?: string
          reminder_time?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      nutrition_calculations: {
        Row: {
          activity: string
          activity_factor: number
          age: number | null
          bmr: number
          body_fat_pct: number | null
          calories: number
          carbs_g: number
          client_id: string
          created_at: string
          created_by: string | null
          direction: string
          fat_g: number
          final_calories: number
          final_carbs_g: number
          final_fat_g: number
          final_protein_g: number
          height_cm: number | null
          id: string
          lean_mass_kg: number | null
          measurement_id: string | null
          method: string
          minimum_calories: number
          preset: string
          protein_g: number
          rate_lb_week: number
          sent: boolean
          sex: string
          tdee: number
          weight_kg: number
          workspace_id: string
        }
        Insert: {
          activity: string
          activity_factor: number
          age?: number | null
          bmr: number
          body_fat_pct?: number | null
          calories: number
          carbs_g: number
          client_id: string
          created_at?: string
          created_by?: string | null
          direction: string
          fat_g: number
          final_calories: number
          final_carbs_g: number
          final_fat_g: number
          final_protein_g: number
          height_cm?: number | null
          id?: string
          lean_mass_kg?: number | null
          measurement_id?: string | null
          method: string
          minimum_calories: number
          preset: string
          protein_g: number
          rate_lb_week: number
          sent?: boolean
          sex: string
          tdee: number
          weight_kg: number
          workspace_id: string
        }
        Update: {
          activity?: string
          activity_factor?: number
          age?: number | null
          bmr?: number
          body_fat_pct?: number | null
          calories?: number
          carbs_g?: number
          client_id?: string
          created_at?: string
          created_by?: string | null
          direction?: string
          fat_g?: number
          final_calories?: number
          final_carbs_g?: number
          final_fat_g?: number
          final_protein_g?: number
          height_cm?: number | null
          id?: string
          lean_mass_kg?: number | null
          measurement_id?: string | null
          method?: string
          minimum_calories?: number
          preset?: string
          protein_g?: number
          rate_lb_week?: number
          sent?: boolean
          sex?: string
          tdee?: number
          weight_kg?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nutrition_calculations_measurement_id_fkey"
            columns: ["measurement_id"]
            isOneToOne: false
            referencedRelation: "body_measurements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nutrition_calculations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      nutrition_feedback_wording: {
        Row: {
          client_id: string
          lines: Json
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          client_id: string
          lines: Json
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          client_id?: string
          lines?: Json
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nutrition_feedback_wording_base_fk"
            columns: ["workspace_id", "client_id"]
            isOneToOne: true
            referencedRelation: "nutrition_targets"
            referencedColumns: ["workspace_id", "client_id"]
          },
          {
            foreignKeyName: "nutrition_feedback_wording_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      nutrition_goal_changes: {
        Row: {
          calculation_id: string | null
          changed_by: string | null
          changed_by_role: string
          client_id: string
          created_at: string
          id: string
          kind: string
          new_calories: number | null
          new_carbs_g: number | null
          new_fat_g: number | null
          new_protein_g: number | null
          note: string
          old_calories: number | null
          old_carbs_g: number | null
          old_fat_g: number | null
          old_protein_g: number | null
          review: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          workspace_id: string
        }
        Insert: {
          calculation_id?: string | null
          changed_by?: string | null
          changed_by_role: string
          client_id: string
          created_at?: string
          id?: string
          kind: string
          new_calories?: number | null
          new_carbs_g?: number | null
          new_fat_g?: number | null
          new_protein_g?: number | null
          note?: string
          old_calories?: number | null
          old_carbs_g?: number | null
          old_fat_g?: number | null
          old_protein_g?: number | null
          review?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          workspace_id: string
        }
        Update: {
          calculation_id?: string | null
          changed_by?: string | null
          changed_by_role?: string
          client_id?: string
          created_at?: string
          id?: string
          kind?: string
          new_calories?: number | null
          new_carbs_g?: number | null
          new_fat_g?: number | null
          new_protein_g?: number | null
          note?: string
          old_calories?: number | null
          old_carbs_g?: number | null
          old_fat_g?: number | null
          old_protein_g?: number | null
          review?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nutrition_goal_changes_calculation_id_fkey"
            columns: ["calculation_id"]
            isOneToOne: false
            referencedRelation: "nutrition_calculations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nutrition_goal_changes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      nutrition_targets: {
        Row: {
          calories: number | null
          carbs_g: number | null
          client_id: string
          fat_g: number | null
          min_calories: number | null
          protein_g: number | null
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          calories?: number | null
          carbs_g?: number | null
          client_id: string
          fat_g?: number | null
          min_calories?: number | null
          protein_g?: number | null
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          calories?: number | null
          carbs_g?: number | null
          client_id?: string
          fat_g?: number | null
          min_calories?: number | null
          protein_g?: number | null
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nutrition_targets_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      nutrition_temp_goals: {
        Row: {
          calories: number
          carbs_g: number | null
          client_id: string
          created_at: string
          created_by: string | null
          ends_on: string
          extra_carbs_g: number | null
          extra_fat_g: number | null
          extra_protein_g: number | null
          fat_g: number | null
          high_days: number[] | null
          high_days_from: string
          id: string
          label: string | null
          pattern: string
          protein_g: number | null
          starts_on: string
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          calories: number
          carbs_g?: number | null
          client_id: string
          created_at?: string
          created_by?: string | null
          ends_on: string
          extra_carbs_g?: number | null
          extra_fat_g?: number | null
          extra_protein_g?: number | null
          fat_g?: number | null
          high_days?: number[] | null
          high_days_from?: string
          id?: string
          label?: string | null
          pattern?: string
          protein_g?: number | null
          starts_on: string
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          calories?: number
          carbs_g?: number | null
          client_id?: string
          created_at?: string
          created_by?: string | null
          ends_on?: string
          extra_carbs_g?: number | null
          extra_fat_g?: number | null
          extra_protein_g?: number | null
          fat_g?: number | null
          high_days?: number[] | null
          high_days_from?: string
          id?: string
          label?: string | null
          pattern?: string
          protein_g?: number | null
          starts_on?: string
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nutrition_temp_goals_base_fk"
            columns: ["workspace_id", "client_id"]
            isOneToOne: false
            referencedRelation: "nutrition_targets"
            referencedColumns: ["workspace_id", "client_id"]
          },
          {
            foreignKeyName: "nutrition_temp_goals_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      nutrition_week_plan_history: {
        Row: {
          client_id: string
          created_at: string
          effective_from: string
          goal_calories: number | null
          id: string
          reason: string
          restored_at: string | null
          restored_by: string | null
          snapshot: Json
          workspace_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          effective_from: string
          goal_calories?: number | null
          id?: string
          reason?: string
          restored_at?: string | null
          restored_by?: string | null
          snapshot: Json
          workspace_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          effective_from?: string
          goal_calories?: number | null
          id?: string
          reason?: string
          restored_at?: string | null
          restored_by?: string | null
          snapshot?: Json
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nutrition_week_plan_history_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      nutrition_week_plans: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          day_overrides: Json | null
          effective_from: string
          extra_carbs_g: number | null
          extra_fat_g: number | null
          extra_protein_g: number | null
          high_days: number[] | null
          high_days_from: string
          hints_on: boolean
          id: string
          manual_high_dates: string[]
          note: string
          pattern: string
          positive_on: boolean
          rest_calories: number | null
          rest_carbs_g: number | null
          rest_fat_g: number | null
          rest_override_carbs_g: number | null
          rest_override_fat_g: number | null
          rest_override_protein_g: number | null
          rest_protein_g: number | null
          train_carbs_g: number | null
          train_fat_g: number | null
          train_protein_g: number | null
          training_calories: number | null
          training_carbs_g: number | null
          training_fat_g: number | null
          training_protein_g: number | null
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          day_overrides?: Json | null
          effective_from: string
          extra_carbs_g?: number | null
          extra_fat_g?: number | null
          extra_protein_g?: number | null
          high_days?: number[] | null
          high_days_from?: string
          hints_on?: boolean
          id?: string
          manual_high_dates?: string[]
          note?: string
          pattern: string
          positive_on?: boolean
          rest_calories?: number | null
          rest_carbs_g?: number | null
          rest_fat_g?: number | null
          rest_override_carbs_g?: number | null
          rest_override_fat_g?: number | null
          rest_override_protein_g?: number | null
          rest_protein_g?: number | null
          train_carbs_g?: number | null
          train_fat_g?: number | null
          train_protein_g?: number | null
          training_calories?: number | null
          training_carbs_g?: number | null
          training_fat_g?: number | null
          training_protein_g?: number | null
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          day_overrides?: Json | null
          effective_from?: string
          extra_carbs_g?: number | null
          extra_fat_g?: number | null
          extra_protein_g?: number | null
          high_days?: number[] | null
          high_days_from?: string
          hints_on?: boolean
          id?: string
          manual_high_dates?: string[]
          note?: string
          pattern?: string
          positive_on?: boolean
          rest_calories?: number | null
          rest_carbs_g?: number | null
          rest_fat_g?: number | null
          rest_override_carbs_g?: number | null
          rest_override_fat_g?: number | null
          rest_override_protein_g?: number | null
          rest_protein_g?: number | null
          train_carbs_g?: number | null
          train_fat_g?: number | null
          train_protein_g?: number | null
          training_calories?: number | null
          training_carbs_g?: number | null
          training_fat_g?: number | null
          training_protein_g?: number | null
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nutrition_week_plans_base_fk"
            columns: ["workspace_id", "client_id"]
            isOneToOne: false
            referencedRelation: "nutrition_targets"
            referencedColumns: ["workspace_id", "client_id"]
          },
          {
            foreignKeyName: "nutrition_week_plans_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      past_clients: {
        Row: {
          email: string
          first_name: string
          full_name: string | null
          joined_at: string | null
          last_name: string
          removed_at: string
          removed_by: string | null
          user_id: string
          workspace_id: string
        }
        Insert: {
          email: string
          first_name?: string
          full_name?: string | null
          joined_at?: string | null
          last_name?: string
          removed_at?: string
          removed_by?: string | null
          user_id: string
          workspace_id: string
        }
        Update: {
          email?: string
          first_name?: string
          full_name?: string | null
          joined_at?: string | null
          last_name?: string
          removed_at?: string
          removed_by?: string | null
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "past_clients_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      paused_clients: {
        Row: {
          paused_at: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          paused_at?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          paused_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "paused_clients_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_records: {
        Row: {
          achieved_at: string
          client_id: string
          exercise_id: string
          id: string
          kind: string
          log_id: string | null
          reps: number | null
          value_kg: number
          workspace_id: string
        }
        Insert: {
          achieved_at: string
          client_id: string
          exercise_id: string
          id?: string
          kind: string
          log_id?: string | null
          reps?: number | null
          value_kg: number
          workspace_id: string
        }
        Update: {
          achieved_at?: string
          client_id?: string
          exercise_id?: string
          id?: string
          kind?: string
          log_id?: string | null
          reps?: number | null
          value_kg?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "personal_records_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_records_log_id_fkey"
            columns: ["log_id"]
            isOneToOne: false
            referencedRelation: "workout_logs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_records_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      planned_swaps: {
        Row: {
          client_id: string
          created_at: string
          name: string
          source_id: string
          source_kind: string
          updated_at: string
          workout_id: string
          workspace_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          name: string
          source_id: string
          source_kind: string
          updated_at?: string
          workout_id: string
          workspace_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          name?: string
          source_id?: string
          source_kind?: string
          updated_at?: string
          workout_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "planned_swaps_workout_id_fkey"
            columns: ["workout_id"]
            isOneToOne: true
            referencedRelation: "workouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "planned_swaps_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      privacy_prefs: {
        Row: {
          share_usage: boolean
          updated_at: string
          user_id: string
        }
        Insert: {
          share_usage?: boolean
          updated_at?: string
          user_id?: string
        }
        Update: {
          share_usage?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      profile_cards: {
        Row: {
          bio: string
          shelf: string[]
          show_bio: boolean
          show_member_since: boolean
          show_shelf: boolean
          show_stickers: boolean
          show_streak: boolean
          show_workouts: boolean
          updated_at: string
          user_id: string
        }
        Insert: {
          bio?: string
          shelf?: string[]
          show_bio?: boolean
          show_member_since?: boolean
          show_shelf?: boolean
          show_stickers?: boolean
          show_streak?: boolean
          show_workouts?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          bio?: string
          shelf?: string[]
          show_bio?: boolean
          show_member_since?: boolean
          show_shelf?: boolean
          show_stickers?: boolean
          show_streak?: boolean
          show_workouts?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_path: string | null
          bio: string
          created_at: string | null
          date_of_birth: string | null
          distance_unit: string | null
          first_name: string
          full_name: string
          id: string
          last_name: string
          sex: string | null
          time_zone: string
          units: string
          updated_at: string | null
          workout_level: number | null
        }
        Insert: {
          avatar_path?: string | null
          bio?: string
          created_at?: string | null
          date_of_birth?: string | null
          distance_unit?: string | null
          first_name?: string
          full_name?: string
          id: string
          last_name?: string
          sex?: string | null
          time_zone?: string
          units?: string
          updated_at?: string | null
          workout_level?: number | null
        }
        Update: {
          avatar_path?: string | null
          bio?: string
          created_at?: string | null
          date_of_birth?: string | null
          distance_unit?: string | null
          first_name?: string
          full_name?: string
          id?: string
          last_name?: string
          sex?: string | null
          time_zone?: string
          units?: string
          updated_at?: string | null
          workout_level?: number | null
        }
        Relationships: []
      }
      program_assignments: {
        Row: {
          cancelled_on: string | null
          client_id: string
          created_at: string
          created_by: string | null
          end_date: string | null
          id: string
          program_id: string | null
          program_name: string
          start_date: string
          updated_at: string
          weeks: number
          workspace_id: string
        }
        Insert: {
          cancelled_on?: string | null
          client_id: string
          created_at?: string
          created_by?: string | null
          end_date?: string | null
          id?: string
          program_id?: string | null
          program_name: string
          start_date: string
          updated_at?: string
          weeks: number
          workspace_id: string
        }
        Update: {
          cancelled_on?: string | null
          client_id?: string
          created_at?: string
          created_by?: string | null
          end_date?: string | null
          id?: string
          program_id?: string | null
          program_name?: string
          start_date?: string
          updated_at?: string
          weeks?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "program_assignments_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: false
            referencedRelation: "programs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "program_assignments_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      program_live_sync_queue: {
        Row: {
          program_id: string
          xact: unknown
        }
        Insert: {
          program_id: string
          xact?: unknown
        }
        Update: {
          program_id?: string
          xact?: unknown
        }
        Relationships: []
      }
      program_workout_alternates: {
        Row: {
          created_at: string
          day: number
          id: string
          position: number
          program_id: string
          updated_at: string
          week: number
          workout_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          day: number
          id?: string
          position?: number
          program_id: string
          updated_at?: string
          week: number
          workout_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          day?: number
          id?: string
          position?: number
          program_id?: string
          updated_at?: string
          week?: number
          workout_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "program_workout_alternates_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: false
            referencedRelation: "programs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "program_workout_alternates_workout_id_fkey"
            columns: ["workout_id"]
            isOneToOne: false
            referencedRelation: "workouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "program_workout_alternates_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      program_workouts: {
        Row: {
          created_at: string
          day: number
          id: string
          position: number
          program_id: string
          updated_at: string
          week: number
          workout_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          day: number
          id?: string
          position?: number
          program_id: string
          updated_at?: string
          week: number
          workout_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          day?: number
          id?: string
          position?: number
          program_id?: string
          updated_at?: string
          week?: number
          workout_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "program_workouts_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: false
            referencedRelation: "programs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "program_workouts_workout_id_fkey"
            columns: ["workout_id"]
            isOneToOne: false
            referencedRelation: "workouts"
            referencedColumns: ["id"]
          },
        ]
      }
      programs: {
        Row: {
          auto_progression: boolean
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          live_sync: boolean
          live_sync_skipped: number
          live_synced_at: string | null
          name: string
          updated_at: string
          weeks: number
          workspace_id: string
        }
        Insert: {
          auto_progression?: boolean
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          live_sync?: boolean
          live_sync_skipped?: number
          live_synced_at?: string | null
          name: string
          updated_at?: string
          weeks?: number
          workspace_id: string
        }
        Update: {
          auto_progression?: boolean
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          live_sync?: boolean
          live_sync_skipped?: number
          live_synced_at?: string | null
          name?: string
          updated_at?: string
          weeks?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "programs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      progress_photo_consents: {
        Row: {
          client_id: string
          consented_at: string
          workspace_id: string
        }
        Insert: {
          client_id: string
          consented_at?: string
          workspace_id: string
        }
        Update: {
          client_id?: string
          consented_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "progress_photo_consents_member_fk"
            columns: ["workspace_id", "client_id"]
            isOneToOne: true
            referencedRelation: "workspace_members"
            referencedColumns: ["workspace_id", "user_id"]
          },
          {
            foreignKeyName: "progress_photo_consents_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      progress_photos: {
        Row: {
          angle: string
          client_id: string
          consented_at: string
          created_at: string
          id: string
          photo_bytes: number
          photo_path: string
          taken_at: string
          taken_on: string
          thumb_bytes: number
          thumb_path: string
          workspace_id: string
        }
        Insert: {
          angle: string
          client_id: string
          consented_at: string
          created_at?: string
          id: string
          photo_bytes: number
          photo_path: string
          taken_at: string
          taken_on: string
          thumb_bytes: number
          thumb_path: string
          workspace_id: string
        }
        Update: {
          angle?: string
          client_id?: string
          consented_at?: string
          created_at?: string
          id?: string
          photo_bytes?: number
          photo_path?: string
          taken_at?: string
          taken_on?: string
          thumb_bytes?: number
          thumb_path?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "progress_photos_consent_fk"
            columns: ["workspace_id", "client_id"]
            isOneToOne: false
            referencedRelation: "progress_photo_consents"
            referencedColumns: ["workspace_id", "client_id"]
          },
          {
            foreignKeyName: "progress_photos_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      promo_codes: {
        Row: {
          active: boolean
          code: string
          created_at: string
          expires_at: string | null
          id: string
          kind: string
          market: Database["public"]["Enums"]["billing_market"] | null
          max_uses: number | null
          months: number | null
          partner_label: string | null
          razorpay_offer_id: string | null
          value: number
        }
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          expires_at?: string | null
          id?: string
          kind: string
          market?: Database["public"]["Enums"]["billing_market"] | null
          max_uses?: number | null
          months?: number | null
          partner_label?: string | null
          razorpay_offer_id?: string | null
          value: number
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          expires_at?: string | null
          id?: string
          kind?: string
          market?: Database["public"]["Enums"]["billing_market"] | null
          max_uses?: number | null
          months?: number | null
          partner_label?: string | null
          razorpay_offer_id?: string | null
          value?: number
        }
        Relationships: []
      }
      promo_redemptions: {
        Row: {
          id: string
          promo_code_id: string
          redeemed_at: string
          workspace_id: string
        }
        Insert: {
          id?: string
          promo_code_id: string
          redeemed_at?: string
          workspace_id: string
        }
        Update: {
          id?: string
          promo_code_id?: string
          redeemed_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "promo_redemptions_promo_code_id_fkey"
            columns: ["promo_code_id"]
            isOneToOne: false
            referencedRelation: "promo_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "promo_redemptions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      push_devices: {
        Row: {
          app_build: number | null
          app_version: string | null
          created_at: string
          platform: string
          secret_hash: string | null
          token: string
          updated_at: string
          user_id: string
        }
        Insert: {
          app_build?: number | null
          app_version?: string | null
          created_at?: string
          platform?: string
          secret_hash?: string | null
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          app_build?: number | null
          app_version?: string | null
          created_at?: string
          platform?: string
          secret_hash?: string | null
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      push_outbox: {
        Row: {
          attempts: number
          body: string | null
          claimed_until: string | null
          created_at: string
          data: Json
          group_key: string
          id: string
          last_error: string | null
          not_before: string
          outcome: string | null
          sent_at: string | null
          title: string | null
          type: string
          user_id: string
          workspace_id: string | null
        }
        Insert: {
          attempts?: number
          body?: string | null
          claimed_until?: string | null
          created_at?: string
          data?: Json
          group_key: string
          id?: string
          last_error?: string | null
          not_before?: string
          outcome?: string | null
          sent_at?: string | null
          title?: string | null
          type: string
          user_id: string
          workspace_id?: string | null
        }
        Update: {
          attempts?: number
          body?: string | null
          claimed_until?: string | null
          created_at?: string
          data?: Json
          group_key?: string
          id?: string
          last_error?: string | null
          not_before?: string
          outcome?: string | null
          sent_at?: string | null
          title?: string | null
          type?: string
          user_id?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "push_outbox_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      push_sender_state: {
        Row: {
          apns_jwt: string | null
          apns_jwt_issued_at: string | null
          apns_key_id: string | null
          fcm_access_token: string | null
          fcm_key_id: string | null
          fcm_token_expires_at: string | null
          id: number
        }
        Insert: {
          apns_jwt?: string | null
          apns_jwt_issued_at?: string | null
          apns_key_id?: string | null
          fcm_access_token?: string | null
          fcm_key_id?: string | null
          fcm_token_expires_at?: string | null
          id?: number
        }
        Update: {
          apns_jwt?: string | null
          apns_jwt_issued_at?: string | null
          apns_key_id?: string | null
          fcm_access_token?: string | null
          fcm_key_id?: string | null
          fcm_token_expires_at?: string | null
          id?: number
        }
        Relationships: []
      }
      recipe_ingredients: {
        Row: {
          brand: string | null
          food_version_id: string
          grams: number
          id: string
          name: string
          position: number
          quantity: number
          recipe_id: string
          serving_label: string
        }
        Insert: {
          brand?: string | null
          food_version_id: string
          grams: number
          id?: string
          name: string
          position: number
          quantity: number
          recipe_id: string
          serving_label: string
        }
        Update: {
          brand?: string | null
          food_version_id?: string
          grams?: number
          id?: string
          name?: string
          position?: number
          quantity?: number
          recipe_id?: string
          serving_label?: string
        }
        Relationships: [
          {
            foreignKeyName: "recipe_ingredients_food_version_id_fkey"
            columns: ["food_version_id"]
            isOneToOne: false
            referencedRelation: "food_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipe_ingredients_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "recipes"
            referencedColumns: ["id"]
          },
        ]
      }
      recipe_shares: {
        Row: {
          client_id: string
          created_at: string
          recipe_id: string
          shared_by: string | null
          workspace_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          recipe_id: string
          shared_by?: string | null
          workspace_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          recipe_id?: string
          shared_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recipe_shares_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "recipes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipe_shares_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      recipe_versions: {
        Row: {
          carbs_100g: number
          carbs_g: number
          created_at: string
          created_by: string | null
          fat_100g: number
          fat_g: number
          fiber_100g: number
          fiber_g: number
          grams_per_serving: number
          id: string
          kcal: number
          kcal_100g: number
          micros: Json
          micros_100g: Json
          name: string
          protein_100g: number
          protein_g: number
          recipe_id: string
          sat_fat_100g: number
          sat_fat_g: number
          sodium_100g: number
          sodium_mg: number
          sugar_100g: number
          sugar_g: number
          total_grams: number
          unknown_nutrients: string[] | null
          yield_servings: number
        }
        Insert: {
          carbs_100g: number
          carbs_g: number
          created_at?: string
          created_by?: string | null
          fat_100g: number
          fat_g: number
          fiber_100g: number
          fiber_g: number
          grams_per_serving: number
          id?: string
          kcal: number
          kcal_100g: number
          micros?: Json
          micros_100g?: Json
          name: string
          protein_100g: number
          protein_g: number
          recipe_id: string
          sat_fat_100g: number
          sat_fat_g: number
          sodium_100g: number
          sodium_mg: number
          sugar_100g: number
          sugar_g: number
          total_grams: number
          unknown_nutrients?: string[] | null
          yield_servings: number
        }
        Update: {
          carbs_100g?: number
          carbs_g?: number
          created_at?: string
          created_by?: string | null
          fat_100g?: number
          fat_g?: number
          fiber_100g?: number
          fiber_g?: number
          grams_per_serving?: number
          id?: string
          kcal?: number
          kcal_100g?: number
          micros?: Json
          micros_100g?: Json
          name?: string
          protein_100g?: number
          protein_g?: number
          recipe_id?: string
          sat_fat_100g?: number
          sat_fat_g?: number
          sodium_100g?: number
          sodium_mg?: number
          sugar_100g?: number
          sugar_g?: number
          total_grams?: number
          unknown_nutrients?: string[] | null
          yield_servings?: number
        }
        Relationships: [
          {
            foreignKeyName: "recipe_versions_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "recipes"
            referencedColumns: ["id"]
          },
        ]
      }
      recipes: {
        Row: {
          audience: string
          categories: string[]
          cook_minutes: number | null
          cooked_weight_g: number | null
          created_at: string
          current_version_id: string | null
          deleted_at: string | null
          description: string | null
          how_to: string
          how_to_marks: Json
          id: string
          is_saved_copy: boolean
          name: string
          notes: string | null
          owner_id: string | null
          owner_role: string
          photo_height: number | null
          photo_path: string | null
          photo_thumb_path: string | null
          photo_width: number | null
          prep_minutes: number | null
          saved_from_recipe_id: string | null
          saved_from_share_id: string | null
          saved_from_user_id: string | null
          shared_all_at: string | null
          updated_at: string
          workspace_id: string
          yield_servings: number
        }
        Insert: {
          audience?: string
          categories?: string[]
          cook_minutes?: number | null
          cooked_weight_g?: number | null
          created_at?: string
          current_version_id?: string | null
          deleted_at?: string | null
          description?: string | null
          how_to?: string
          how_to_marks?: Json
          id?: string
          is_saved_copy?: boolean
          name: string
          notes?: string | null
          owner_id?: string | null
          owner_role: string
          photo_height?: number | null
          photo_path?: string | null
          photo_thumb_path?: string | null
          photo_width?: number | null
          prep_minutes?: number | null
          saved_from_recipe_id?: string | null
          saved_from_share_id?: string | null
          saved_from_user_id?: string | null
          shared_all_at?: string | null
          updated_at?: string
          workspace_id: string
          yield_servings: number
        }
        Update: {
          audience?: string
          categories?: string[]
          cook_minutes?: number | null
          cooked_weight_g?: number | null
          created_at?: string
          current_version_id?: string | null
          deleted_at?: string | null
          description?: string | null
          how_to?: string
          how_to_marks?: Json
          id?: string
          is_saved_copy?: boolean
          name?: string
          notes?: string | null
          owner_id?: string | null
          owner_role?: string
          photo_height?: number | null
          photo_path?: string | null
          photo_thumb_path?: string | null
          photo_width?: number | null
          prep_minutes?: number | null
          saved_from_recipe_id?: string | null
          saved_from_share_id?: string | null
          saved_from_user_id?: string | null
          shared_all_at?: string | null
          updated_at?: string
          workspace_id?: string
          yield_servings?: number
        }
        Relationships: [
          {
            foreignKeyName: "recipes_current_version_fk"
            columns: ["current_version_id"]
            isOneToOne: false
            referencedRelation: "recipe_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipes_saved_from_recipe_id_fkey"
            columns: ["saved_from_recipe_id"]
            isOneToOne: false
            referencedRelation: "recipes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipes_saved_from_share_id_fkey"
            columns: ["saved_from_share_id"]
            isOneToOne: false
            referencedRelation: "community_recipes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recipes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      ref_food_labels: {
        Row: {
          created_at: string
          detail: string | null
          everyday: number | null
          food_id: string
          short_name: string
          short_norm: string | null
          unit_word: string | null
        }
        Insert: {
          created_at?: string
          detail?: string | null
          everyday?: number | null
          food_id: string
          short_name: string
          short_norm?: string | null
          unit_word?: string | null
        }
        Update: {
          created_at?: string
          detail?: string | null
          everyday?: number | null
          food_id?: string
          short_name?: string
          short_norm?: string | null
          unit_word?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ref_food_labels_food_id_fkey"
            columns: ["food_id"]
            isOneToOne: true
            referencedRelation: "foods"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_credits: {
        Row: {
          applied_at: string | null
          applied_subscription_id: string | null
          attempts: number
          claimed_at: string | null
          created_at: string
          earned_at: string
          expires_at: string
          id: string
          last_error: string | null
          note: string | null
          period_end_after: string | null
          period_end_before: string | null
          referral_id: string | null
          referrer_key: string | null
          referrer_name: string | null
          referrer_workspace: string | null
          source: string
          status: string
          updated_at: string
          void_at: string | null
          void_reason: string | null
        }
        Insert: {
          applied_at?: string | null
          applied_subscription_id?: string | null
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          earned_at?: string
          expires_at: string
          id?: string
          last_error?: string | null
          note?: string | null
          period_end_after?: string | null
          period_end_before?: string | null
          referral_id?: string | null
          referrer_key?: string | null
          referrer_name?: string | null
          referrer_workspace?: string | null
          source: string
          status?: string
          updated_at?: string
          void_at?: string | null
          void_reason?: string | null
        }
        Update: {
          applied_at?: string | null
          applied_subscription_id?: string | null
          attempts?: number
          claimed_at?: string | null
          created_at?: string
          earned_at?: string
          expires_at?: string
          id?: string
          last_error?: string | null
          note?: string | null
          period_end_after?: string | null
          period_end_before?: string | null
          referral_id?: string | null
          referrer_key?: string | null
          referrer_name?: string | null
          referrer_workspace?: string | null
          source?: string
          status?: string
          updated_at?: string
          void_at?: string | null
          void_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "referral_credits_referral_id_fkey"
            columns: ["referral_id"]
            isOneToOne: true
            referencedRelation: "referrals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_credits_referrer_workspace_fkey"
            columns: ["referrer_workspace"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      referrals: {
        Row: {
          checked_at: string | null
          code_used: string | null
          first_paid_at: string | null
          flags: string[]
          id: string
          qualified_at: string | null
          referred_display: string | null
          referred_workspace: string | null
          referrer_name: string | null
          referrer_workspace: string | null
          rewarded_at: string | null
          signed_up_at: string
          status: string
          updated_at: string
          void_at: string | null
          void_reason: string | null
        }
        Insert: {
          checked_at?: string | null
          code_used?: string | null
          first_paid_at?: string | null
          flags?: string[]
          id?: string
          qualified_at?: string | null
          referred_display?: string | null
          referred_workspace?: string | null
          referrer_name?: string | null
          referrer_workspace?: string | null
          rewarded_at?: string | null
          signed_up_at?: string
          status?: string
          updated_at?: string
          void_at?: string | null
          void_reason?: string | null
        }
        Update: {
          checked_at?: string | null
          code_used?: string | null
          first_paid_at?: string | null
          flags?: string[]
          id?: string
          qualified_at?: string | null
          referred_display?: string | null
          referred_workspace?: string | null
          referrer_name?: string | null
          referrer_workspace?: string | null
          rewarded_at?: string | null
          signed_up_at?: string
          status?: string
          updated_at?: string
          void_at?: string | null
          void_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "referrals_referred_workspace_fkey"
            columns: ["referred_workspace"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referrals_referrer_workspace_fkey"
            columns: ["referrer_workspace"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      scan_field_settings: {
        Row: {
          fields: string[]
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          fields: string[]
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          fields?: string[]
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scan_field_settings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      scanned_foods: {
        Row: {
          created_at: string
          food_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          food_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          food_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scanned_foods_food_id_fkey"
            columns: ["food_id"]
            isOneToOne: false
            referencedRelation: "foods"
            referencedColumns: ["id"]
          },
        ]
      }
      shopping_list_items: {
        Row: {
          amount: string | null
          checked: boolean
          created_at: string
          id: string
          list_id: string
          name: string
          plan_key: string | null
          source: string
          updated_at: string
        }
        Insert: {
          amount?: string | null
          checked?: boolean
          created_at?: string
          id?: string
          list_id: string
          name: string
          plan_key?: string | null
          source: string
          updated_at?: string
        }
        Update: {
          amount?: string | null
          checked?: boolean
          created_at?: string
          id?: string
          list_id?: string
          name?: string
          plan_key?: string | null
          source?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shopping_list_items_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "shopping_lists"
            referencedColumns: ["id"]
          },
        ]
      }
      shopping_list_recipes: {
        Row: {
          created_at: string
          list_id: string
          recipe_id: string
          servings: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          list_id: string
          recipe_id: string
          servings: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          list_id?: string
          recipe_id?: string
          servings?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shopping_list_recipes_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "shopping_lists"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shopping_list_recipes_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "recipes"
            referencedColumns: ["id"]
          },
        ]
      }
      shopping_lists: {
        Row: {
          client_id: string
          created_at: string
          id: string
          kind: string
          name: string | null
          updated_at: string
          week_start: string | null
          workspace_id: string
        }
        Insert: {
          client_id: string
          created_at?: string
          id?: string
          kind: string
          name?: string | null
          updated_at?: string
          week_start?: string | null
          workspace_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          id?: string
          kind?: string
          name?: string | null
          updated_at?: string
          week_start?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shopping_lists_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      sticker_awards: {
        Row: {
          client_id: string
          count: number
          first_earned_at: string
          first_log_id: string | null
          last_earned_at: string
          shiny: boolean
          sticker_key: string
          workspace_id: string
        }
        Insert: {
          client_id: string
          count?: number
          first_earned_at?: string
          first_log_id?: string | null
          last_earned_at?: string
          shiny?: boolean
          sticker_key: string
          workspace_id: string
        }
        Update: {
          client_id?: string
          count?: number
          first_earned_at?: string
          first_log_id?: string | null
          last_earned_at?: string
          shiny?: boolean
          sticker_key?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sticker_awards_first_log_id_fkey"
            columns: ["first_log_id"]
            isOneToOne: false
            referencedRelation: "workout_logs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sticker_awards_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      trial_claims: {
        Row: {
          business_key: string
          claimed_at: string
          normalised_email: string
          workspace_id: string | null
        }
        Insert: {
          business_key: string
          claimed_at?: string
          normalised_email: string
          workspace_id?: string | null
        }
        Update: {
          business_key?: string
          claimed_at?: string
          normalised_email?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "trial_claims_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      user_agreements: {
        Row: {
          agreed_at: string
          kind: string
          recorded_at: string
          source: string
          user_id: string
          version: string
        }
        Insert: {
          agreed_at: string
          kind: string
          recorded_at?: string
          source: string
          user_id: string
          version: string
        }
        Update: {
          agreed_at?: string
          kind?: string
          recorded_at?: string
          source?: string
          user_id?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_agreements_version_fk"
            columns: ["kind", "version"]
            isOneToOne: false
            referencedRelation: "agreement_versions"
            referencedColumns: ["kind", "version"]
          },
        ]
      }
      user_food_servings: {
        Row: {
          food_id: string
          grams: number
          label: string
          updated_at: string
          user_id: string
        }
        Insert: {
          food_id: string
          grams: number
          label: string
          updated_at?: string
          user_id: string
        }
        Update: {
          food_id?: string
          grams?: number
          label?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_food_servings_food_id_fkey"
            columns: ["food_id"]
            isOneToOne: false
            referencedRelation: "foods"
            referencedColumns: ["id"]
          },
        ]
      }
      workout_blocks: {
        Row: {
          amrap_name: string | null
          amrap_seconds: number | null
          client_id: string | null
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["block_kind"]
          position: number
          section_id: string | null
          section_name: string | null
          updated_at: string
          workout_id: string
          workspace_id: string
        }
        Insert: {
          amrap_name?: string | null
          amrap_seconds?: number | null
          client_id?: string | null
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["block_kind"]
          position: number
          section_id?: string | null
          section_name?: string | null
          updated_at?: string
          workout_id: string
          workspace_id: string
        }
        Update: {
          amrap_name?: string | null
          amrap_seconds?: number | null
          client_id?: string | null
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["block_kind"]
          position?: number
          section_id?: string | null
          section_name?: string | null
          updated_at?: string
          workout_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workout_blocks_workout_id_fkey"
            columns: ["workout_id"]
            isOneToOne: false
            referencedRelation: "workouts"
            referencedColumns: ["id"]
          },
        ]
      }
      workout_exercises: {
        Row: {
          block_id: string
          client_id: string | null
          client_picks: boolean
          created_at: string
          each_side: boolean
          exercise_id: string
          id: string
          note: string | null
          position: number
          tempo: string | null
          tracking_type: Database["public"]["Enums"]["tracking_type"] | null
          updated_at: string
          weight_per_side: boolean
          workout_id: string
          workspace_id: string
        }
        Insert: {
          block_id: string
          client_id?: string | null
          client_picks?: boolean
          created_at?: string
          each_side?: boolean
          exercise_id: string
          id?: string
          note?: string | null
          position: number
          tempo?: string | null
          tracking_type?: Database["public"]["Enums"]["tracking_type"] | null
          updated_at?: string
          weight_per_side?: boolean
          workout_id: string
          workspace_id: string
        }
        Update: {
          block_id?: string
          client_id?: string | null
          client_picks?: boolean
          created_at?: string
          each_side?: boolean
          exercise_id?: string
          id?: string
          note?: string | null
          position?: number
          tempo?: string | null
          tracking_type?: Database["public"]["Enums"]["tracking_type"] | null
          updated_at?: string
          weight_per_side?: boolean
          workout_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workout_exercises_block_id_fkey"
            columns: ["block_id"]
            isOneToOne: false
            referencedRelation: "workout_blocks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workout_exercises_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      workout_log_comments: {
        Row: {
          author_id: string | null
          body: string
          client_id: string
          created_at: string
          id: string
          log_id: string
          workspace_id: string
        }
        Insert: {
          author_id?: string | null
          body: string
          client_id: string
          created_at?: string
          id?: string
          log_id: string
          workspace_id: string
        }
        Update: {
          author_id?: string | null
          body?: string
          client_id?: string
          created_at?: string
          id?: string
          log_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workout_log_comments_log_id_fkey"
            columns: ["log_id"]
            isOneToOne: false
            referencedRelation: "workout_logs"
            referencedColumns: ["id"]
          },
        ]
      }
      workout_logs: {
        Row: {
          any_time_workout_id: string | null
          auto_finished: boolean
          client_id: string
          corrected_at: string | null
          corrected_by: string | null
          created_at: string
          feel: number | null
          finished_at: string | null
          hand_back_requested_at: string | null
          id: string
          last_activity_at: string
          logged_by: string | null
          name: string
          notes: string | null
          replaces_workout_id: string | null
          revision: number
          started_at: string
          status: Database["public"]["Enums"]["log_status"]
          swap_kind: string | null
          taken_over_from: string | null
          updated_at: string
          workout_id: string | null
          workspace_id: string
        }
        Insert: {
          any_time_workout_id?: string | null
          auto_finished?: boolean
          client_id: string
          corrected_at?: string | null
          corrected_by?: string | null
          created_at?: string
          feel?: number | null
          finished_at?: string | null
          hand_back_requested_at?: string | null
          id?: string
          last_activity_at?: string
          logged_by?: string | null
          name: string
          notes?: string | null
          replaces_workout_id?: string | null
          revision?: number
          started_at?: string
          status?: Database["public"]["Enums"]["log_status"]
          swap_kind?: string | null
          taken_over_from?: string | null
          updated_at?: string
          workout_id?: string | null
          workspace_id: string
        }
        Update: {
          any_time_workout_id?: string | null
          auto_finished?: boolean
          client_id?: string
          corrected_at?: string | null
          corrected_by?: string | null
          created_at?: string
          feel?: number | null
          finished_at?: string | null
          hand_back_requested_at?: string | null
          id?: string
          last_activity_at?: string
          logged_by?: string | null
          name?: string
          notes?: string | null
          replaces_workout_id?: string | null
          revision?: number
          started_at?: string
          status?: Database["public"]["Enums"]["log_status"]
          swap_kind?: string | null
          taken_over_from?: string | null
          updated_at?: string
          workout_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workout_logs_workout_id_fkey"
            columns: ["workout_id"]
            isOneToOne: false
            referencedRelation: "workouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workout_logs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workout_section_types: {
        Row: {
          hidden: string[]
          names: string[]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          hidden?: string[]
          names: string[]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          hidden?: string[]
          names?: string[]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workout_section_types_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workout_sets: {
        Row: {
          auto_filled: boolean
          client_id: string | null
          created_at: string
          id: string
          note: string | null
          position: number
          rest_seconds: number
          set_type: Database["public"]["Enums"]["set_type"]
          target_distance_m: number | null
          target_duration_s: number | null
          target_incline_pct: number | null
          target_level: number | null
          target_reps_max: number | null
          target_reps_min: number | null
          target_weight_kg: number | null
          to_failure: boolean
          updated_at: string
          workout_exercise_id: string
          workout_id: string
          workspace_id: string
        }
        Insert: {
          auto_filled?: boolean
          client_id?: string | null
          created_at?: string
          id?: string
          note?: string | null
          position: number
          rest_seconds?: number
          set_type?: Database["public"]["Enums"]["set_type"]
          target_distance_m?: number | null
          target_duration_s?: number | null
          target_incline_pct?: number | null
          target_level?: number | null
          target_reps_max?: number | null
          target_reps_min?: number | null
          target_weight_kg?: number | null
          to_failure?: boolean
          updated_at?: string
          workout_exercise_id: string
          workout_id: string
          workspace_id: string
        }
        Update: {
          auto_filled?: boolean
          client_id?: string | null
          created_at?: string
          id?: string
          note?: string | null
          position?: number
          rest_seconds?: number
          set_type?: Database["public"]["Enums"]["set_type"]
          target_distance_m?: number | null
          target_duration_s?: number | null
          target_incline_pct?: number | null
          target_level?: number | null
          target_reps_max?: number | null
          target_reps_min?: number | null
          target_weight_kg?: number | null
          to_failure?: boolean
          updated_at?: string
          workout_exercise_id?: string
          workout_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workout_sets_workout_exercise_id_fkey"
            columns: ["workout_exercise_id"]
            isOneToOne: false
            referencedRelation: "workout_exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      workout_substitutes: {
        Row: {
          client_id: string | null
          created_at: string
          exercise_id: string
          id: string
          note: string | null
          position: number
          sets: Json
          updated_at: string
          workout_exercise_id: string
          workout_id: string
          workspace_id: string
        }
        Insert: {
          client_id?: string | null
          created_at?: string
          exercise_id: string
          id?: string
          note?: string | null
          position: number
          sets: Json
          updated_at?: string
          workout_exercise_id: string
          workout_id: string
          workspace_id: string
        }
        Update: {
          client_id?: string | null
          created_at?: string
          exercise_id?: string
          id?: string
          note?: string | null
          position?: number
          sets?: Json
          updated_at?: string
          workout_exercise_id?: string
          workout_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workout_substitutes_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workout_substitutes_workout_exercise_id_fkey"
            columns: ["workout_exercise_id"]
            isOneToOne: false
            referencedRelation: "workout_exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      workouts: {
        Row: {
          any_time: boolean
          assignment_id: string | null
          client_id: string | null
          created_at: string
          created_by: string | null
          customised_at: string | null
          from_any_time_id: string | null
          id: string
          name: string
          notes: string | null
          planned_on: string | null
          scheduled_on: string | null
          source_hash: string | null
          source_workout_id: string | null
          swapped_from_on: string | null
          taken_back_at: string | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          any_time?: boolean
          assignment_id?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          customised_at?: string | null
          from_any_time_id?: string | null
          id?: string
          name: string
          notes?: string | null
          planned_on?: string | null
          scheduled_on?: string | null
          source_hash?: string | null
          source_workout_id?: string | null
          swapped_from_on?: string | null
          taken_back_at?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          any_time?: boolean
          assignment_id?: string | null
          client_id?: string | null
          created_at?: string
          created_by?: string | null
          customised_at?: string | null
          from_any_time_id?: string | null
          id?: string
          name?: string
          notes?: string | null
          planned_on?: string | null
          scheduled_on?: string | null
          source_hash?: string | null
          source_workout_id?: string | null
          swapped_from_on?: string | null
          taken_back_at?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workouts_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "program_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workouts_source_workout_id_fkey"
            columns: ["source_workout_id"]
            isOneToOne: false
            referencedRelation: "workouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workouts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_billing: {
        Row: {
          active_choice_at: string | null
          buyer_gstin: string | null
          buyer_legal_name: string | null
          buyer_state_code: string | null
          cancel_at_period_end: boolean
          cancelled_at: string | null
          client_limit_override: number | null
          comp_reason: string | null
          comp_until: string | null
          current_period_end: string | null
          free_months_earned: number
          free_months_used: number
          interval: Database["public"]["Enums"]["billing_interval"] | null
          last_event_at: string | null
          market: Database["public"]["Enums"]["billing_market"]
          market_flag: string | null
          normalised_email: string | null
          past_due_since: string | null
          payment_method_kind: string | null
          pending_tier_code: Database["public"]["Enums"]["billing_tier"] | null
          plan_ended_at: string | null
          plan_ended_reason: string | null
          plan_ended_tier: Database["public"]["Enums"]["billing_tier"] | null
          price_book: number
          promo_code: string | null
          promo_discount: Json | null
          razorpay_customer_id: string | null
          razorpay_subscription_id: string | null
          referral_code: string | null
          referred_by_workspace: string | null
          replacement_subscription_id: string | null
          signup_ip_country: string | null
          status: Database["public"]["Enums"]["billing_status"]
          subscription_ends_at: string | null
          tier_code: Database["public"]["Enums"]["billing_tier"]
          timezone: string | null
          trial_ends_at: string | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          active_choice_at?: string | null
          buyer_gstin?: string | null
          buyer_legal_name?: string | null
          buyer_state_code?: string | null
          cancel_at_period_end?: boolean
          cancelled_at?: string | null
          client_limit_override?: number | null
          comp_reason?: string | null
          comp_until?: string | null
          current_period_end?: string | null
          free_months_earned?: number
          free_months_used?: number
          interval?: Database["public"]["Enums"]["billing_interval"] | null
          last_event_at?: string | null
          market?: Database["public"]["Enums"]["billing_market"]
          market_flag?: string | null
          normalised_email?: string | null
          past_due_since?: string | null
          payment_method_kind?: string | null
          pending_tier_code?: Database["public"]["Enums"]["billing_tier"] | null
          plan_ended_at?: string | null
          plan_ended_reason?: string | null
          plan_ended_tier?: Database["public"]["Enums"]["billing_tier"] | null
          price_book?: number
          promo_code?: string | null
          promo_discount?: Json | null
          razorpay_customer_id?: string | null
          razorpay_subscription_id?: string | null
          referral_code?: string | null
          referred_by_workspace?: string | null
          replacement_subscription_id?: string | null
          signup_ip_country?: string | null
          status?: Database["public"]["Enums"]["billing_status"]
          subscription_ends_at?: string | null
          tier_code?: Database["public"]["Enums"]["billing_tier"]
          timezone?: string | null
          trial_ends_at?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          active_choice_at?: string | null
          buyer_gstin?: string | null
          buyer_legal_name?: string | null
          buyer_state_code?: string | null
          cancel_at_period_end?: boolean
          cancelled_at?: string | null
          client_limit_override?: number | null
          comp_reason?: string | null
          comp_until?: string | null
          current_period_end?: string | null
          free_months_earned?: number
          free_months_used?: number
          interval?: Database["public"]["Enums"]["billing_interval"] | null
          last_event_at?: string | null
          market?: Database["public"]["Enums"]["billing_market"]
          market_flag?: string | null
          normalised_email?: string | null
          past_due_since?: string | null
          payment_method_kind?: string | null
          pending_tier_code?: Database["public"]["Enums"]["billing_tier"] | null
          plan_ended_at?: string | null
          plan_ended_reason?: string | null
          plan_ended_tier?: Database["public"]["Enums"]["billing_tier"] | null
          price_book?: number
          promo_code?: string | null
          promo_discount?: Json | null
          razorpay_customer_id?: string | null
          razorpay_subscription_id?: string | null
          referral_code?: string | null
          referred_by_workspace?: string | null
          replacement_subscription_id?: string | null
          signup_ip_country?: string | null
          status?: Database["public"]["Enums"]["billing_status"]
          subscription_ends_at?: string | null
          tier_code?: Database["public"]["Enums"]["billing_tier"]
          timezone?: string | null
          trial_ends_at?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_billing_referred_by_workspace_fkey"
            columns: ["referred_by_workspace"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_billing_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_members: {
        Row: {
          created_at: string | null
          role: Database["public"]["Enums"]["member_role"]
          user_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string | null
          role: Database["public"]["Enums"]["member_role"]
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string | null
          role?: Database["public"]["Enums"]["member_role"]
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_members_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          badge_style: string
          created_at: string | null
          id: string
          is_test: boolean
          name: string
          new_clients_can_swap: boolean
        }
        Insert: {
          badge_style?: string
          created_at?: string | null
          id?: string
          is_test?: boolean
          name: string
          new_clients_can_swap?: boolean
        }
        Update: {
          badge_style?: string
          created_at?: string | null
          id?: string
          is_test?: boolean
          name?: string
          new_clients_can_swap?: boolean
        }
        Relationships: []
      }
    }
    Views: {
      community_profiles: {
        Row: {
          avatar_path: string | null
          first_name: string | null
          id: string | null
          last_name: string | null
        }
        Insert: {
          avatar_path?: string | null
          first_name?: string | null
          id?: string | null
          last_name?: string | null
        }
        Update: {
          avatar_path?: string | null
          first_name?: string | null
          id?: string | null
          last_name?: string | null
        }
        Relationships: []
      }
      metric_entries: {
        Row: {
          client_id: string | null
          created_at: string | null
          entered_by: string | null
          entered_by_role: string | null
          external_id: string | null
          id: string | null
          measured_at: string | null
          measured_on: string | null
          metric_key: string | null
          origin: string | null
          source: string | null
          value: number | null
          workspace_id: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      accept_invite_for: {
        Args: { p_invite_id: string; p_user_id: string }
        Returns: string
      }
      account_deletion_info: {
        Args: { p_user: string }
        Returns: {
          client_name: string
          coach_email: string
          coach_first_name: string
          is_coach: boolean
          workspace_name: string
        }[]
      }
      act_on_insight: {
        Args: { p_action: string; p_insight_id: string; p_note?: string }
        Returns: string
      }
      act_on_weekly_draft: {
        Args: { p_action: string; p_draft_id: string; p_message?: string }
        Returns: string
      }
      activity_to_review_count: {
        Args: { p_client?: string; p_workspace: string }
        Returns: number
      }
      add_food_to_new_meal: {
        Args: {
          p_eaten_at: string
          p_eaten_on: string
          p_items: Json
          p_meal_id: string
          p_workspace_id: string
        }
        Returns: string
      }
      add_group_members: {
        Args: { p_client_ids: string[]; p_group_id: string }
        Returns: number
      }
      add_meal_items: {
        Args: { p_items: Json; p_meal_id: string }
        Returns: string[]
      }
      add_progress_photo: {
        Args: {
          p_angle: string
          p_ext: string
          p_id: string
          p_taken_at: string
          p_taken_on: string
          p_workspace_id: string
        }
        Returns: string
      }
      add_workout_to_rest_day: {
        Args: {
          p_day: string
          p_id: string
          p_name: string
          p_source_id: string
          p_source_kind: string
        }
        Returns: {
          client_id: string
          created_at: string
          day: string
          id: string
          log_id: string | null
          name: string
          removed_at: string | null
          removed_by: string | null
          source_id: string | null
          source_kind: string
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "client_added_workouts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      added_day_over: {
        Args: { p_client: string; p_day: string; p_workspace: string }
        Returns: boolean
      }
      admin_assistant_access_add: {
        Args: { p_coach: string; p_workspace: string }
        Returns: boolean
      }
      admin_assistant_access_list: {
        Args: never
        Returns: {
          added_at: string
          added_by_email: string
          coach_email: string
          coach_id: string
          coach_name: string
          coach_role: string
          workspace_id: string
          workspace_name: string
        }[]
      }
      admin_assistant_access_remove: {
        Args: { p_coach: string; p_workspace: string }
        Returns: boolean
      }
      admin_assistant_client_switch_live: { Args: never; Returns: boolean }
      admin_assistant_feedback: {
        Args: { p_limit?: number }
        Returns: {
          answer_kind: string
          coach_id: string
          created_at: string
          id: string
          question: string
          reason: string
          thumb: string
          workspace_id: string
        }[]
      }
      admin_assistant_usage: { Args: never; Returns: Json }
      admin_audit: {
        Args: { p_limit?: number }
        Returns: {
          action: string
          admin_id: string
          admin_name: string
          at: string
          details: Json
          id: number
          target_name: string
          target_user_id: string
        }[]
      }
      admin_billing_attention: {
        Args: { p_limit?: number }
        Returns: {
          attempts: number
          error: string
          event_type: string
          flag: string
          id: string
          processed_at: string
          razorpay_event_id: string
          received_at: string
          workspace_id: string
          workspace_name: string
        }[]
      }
      admin_billing_coaches: {
        Args: never
        Returns: {
          active_clients: number
          cancel_at_period_end: boolean
          client_limit: number
          client_limit_override: number
          comp_reason: string
          comp_until: string
          current_period_end: string
          has_billing: boolean
          interval: Database["public"]["Enums"]["billing_interval"]
          is_test: boolean
          market: Database["public"]["Enums"]["billing_market"]
          market_flag: string
          open_invites: number
          paused_clients: number
          pending_tier_code: Database["public"]["Enums"]["billing_tier"]
          seats_in_use: number
          status: Database["public"]["Enums"]["billing_status"]
          tier_code: Database["public"]["Enums"]["billing_tier"]
          trial_ends_at: string
          workspace_id: string
        }[]
      }
      admin_billing_event_types: { Args: never; Returns: string[] }
      admin_billing_events: {
        Args: {
          p_flagged_only?: boolean
          p_limit?: number
          p_show_test?: boolean
          p_type?: string
          p_ws?: string
        }
        Returns: {
          attempts: number
          error: string
          event_type: string
          flag: string
          id: string
          next_retry_at: string
          processed_at: string
          razorpay_event_id: string
          received_at: string
          workspace_id: string
          workspace_name: string
        }[]
      }
      admin_billing_events_export: {
        Args: {
          p_flagged_only?: boolean
          p_show_test?: boolean
          p_type?: string
          p_ws?: string
        }
        Returns: {
          attempts: number
          error: string
          event_type: string
          flag: string
          id: string
          next_retry_at: string
          processed_at: string
          razorpay_event_id: string
          received_at: string
          workspace_id: string
          workspace_name: string
        }[]
      }
      admin_billing_list: {
        Args: { p_limit?: number; p_ws?: string }
        Returns: {
          amount_minor: number
          can_check: boolean
          currency: string
          delete_allowed_until: string
          ends_with_trial: boolean
          event_type: string
          handle_id: string
          handle_kind: string
          happened_at: string
          kind: string
          last_answer: string
          last_answered_at: string
          last_status: string
          other_paid_at: string
          other_payment_id: string
          paid_at: string
          paid_twice_listed: boolean
          payment_id: string
          plan_running: boolean
          reason: string
          right_account: boolean
          subscription_ended: boolean
          subscription_id: string
          workspace_id: string
          workspace_name: string
        }[]
      }
      admin_billing_mark_handled: {
        Args: { p_id: string; p_kind: string; p_note: string }
        Returns: undefined
      }
      admin_billing_paused: {
        Args: { p_ws: string }
        Returns: {
          name: string
          paused_at: string
          user_id: string
        }[]
      }
      admin_billing_payments: {
        Args: { p_limit?: number; p_ws?: string }
        Returns: {
          amount_minor: number
          created_at: string
          currency: string
          fee_minor: number
          id: string
          initiated_by: string
          is_test: boolean
          method: string
          paid_at: string
          razorpay_payment_id: string
          status: string
          tax_minor: number
          workspace_id: string
          workspace_name: string
        }[]
      }
      admin_can_invite: {
        Args: { p_emails?: string[]; p_workspace_id: string }
        Returns: boolean
      }
      admin_cancel_invite: { Args: { p_invite_id: string }; Returns: undefined }
      admin_client: { Args: { p_user_id: string }; Returns: Json }
      admin_coach: { Args: { p_user_id: string }; Returns: Json }
      admin_coach_delete_files: {
        Args: { p_user_ids?: string[]; p_workspace_id: string }
        Returns: {
          bucket_id: string
          name: string
        }[]
      }
      admin_coach_delete_preview: {
        Args: { p_workspace_id: string }
        Returns: Json
      }
      admin_coach_email_status: {
        Args: { p_admin_id: string; p_email: string }
        Returns: string
      }
      admin_coaches: {
        Args: never
        Returns: {
          clients: number
          clients_assigned_week: number
          created_at: string
          health: string
          is_test: boolean
          last_active: string
          name: string
          programs_assigned_week: number
          role: Database["public"]["Enums"]["member_role"]
          user_id: string
          workouts_assigned_week: number
          workouts_built_week: number
          workspace_id: string
          workspace_name: string
        }[]
      }
      admin_create_coach: {
        Args: {
          p_admin_id: string
          p_user_id: string
          p_workspace_name: string
        }
        Returns: string
      }
      admin_delete_coach: {
        Args: {
          p_admin_id: string
          p_confirm_name: string
          p_workspace_id: string
        }
        Returns: Json
      }
      admin_health_latest: { Args: never; Returns: Json }
      admin_invite_log: {
        Args: { p_limit?: number; p_user_id?: string }
        Returns: {
          accepted_at: string
          created_at: string
          email: string
          expires_at: string
          first_name: string
          id: string
          last_name: string
          status: string
          workspace_id: string
          workspace_name: string
        }[]
      }
      admin_list_admins: {
        Args: never
        Returns: {
          created_at: string
          email: string
          first_name: string
          last_name: string
          role: Database["public"]["Enums"]["admin_role"]
          user_id: string
        }[]
      }
      admin_log_action: {
        Args: { p_action: string; p_details: Json; p_target: string }
        Returns: undefined
      }
      admin_log_timeline_view: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      admin_me: {
        Args: never
        Returns: {
          email: string
          role: Database["public"]["Enums"]["admin_role"]
        }[]
      }
      admin_mfa_clear_failures: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      admin_mfa_note_failure: { Args: { p_user_id: string }; Returns: string }
      admin_mfa_take_attempt: { Args: { p_user_id: string }; Returns: number }
      admin_move_client: {
        Args: {
          p_from_workspace_id: string
          p_to_workspace_id: string
          p_user_id: string
        }
        Returns: undefined
      }
      admin_needs_attention: {
        Args: never
        Returns: {
          action: string
          invite_id: string
          kind: string
          name: string
          since: string
          user_id: string
        }[]
      }
      admin_overview: { Args: never; Returns: Json }
      admin_owner_overview: { Args: { p_show_test?: boolean }; Returns: Json }
      admin_people: {
        Args: never
        Returns: {
          coach_id: string
          coach_name: string
          email: string
          kind: string
          name: string
          user_id: string
        }[]
      }
      admin_push_log: {
        Args: { p_limit?: number; p_user_id?: string }
        Returns: {
          at: string
          attempts: number
          id: string
          last_error: string
          name: string
          outcome: string
          sent_at: string
          type: string
          user_id: string
        }[]
      }
      admin_record_code: {
        Args: { p_session_id: string; p_user_id: string }
        Returns: string
      }
      admin_remove_admin: { Args: { p_user_id: string }; Returns: undefined }
      admin_remove_client: { Args: { p_user_id: string }; Returns: undefined }
      admin_require_owner: { Args: never; Returns: boolean }
      admin_require_owner_fresh: { Args: never; Returns: boolean }
      admin_reset_two_step: {
        Args: { p_admin_id: string; p_details: Json; p_user_id: string }
        Returns: Json
      }
      admin_run_health_check: { Args: never; Returns: Json }
      admin_send_test_push: { Args: { p_user_id: string }; Returns: string }
      admin_set_admin: {
        Args: {
          p_email: string
          p_role: Database["public"]["Enums"]["admin_role"]
        }
        Returns: string
      }
      admin_two_step_setup_done: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      admin_two_step_setup_take: {
        Args: { p_user_id: string }
        Returns: boolean
      }
      admin_view_as_snapshot: { Args: { p_user_id: string }; Returns: Json }
      analytics_internal: { Args: never; Returns: boolean }
      apply_award: { Args: { p_log_id: string; p_result: Json }; Returns: Json }
      archive_group_chat: { Args: { p_group_id: string }; Returns: undefined }
      assessment_attaching: { Args: never; Returns: boolean }
      assessment_write_allowed: { Args: never; Returns: boolean }
      assign_meal_plan: {
        Args: {
          p_client_ids: string[]
          p_plan_id: string
          p_starts_on: string
          p_weeks: number
        }
        Returns: Json
      }
      assign_program: {
        Args: {
          p_assignment_id: string
          p_client_id: string
          p_program_id: string
          p_start_date: string
        }
        Returns: string
      }
      assistant_assign_meal_plan: {
        Args: {
          p_clients: Json
          p_plan: Json
          p_starts_on: string
          p_weeks: number
          p_workspace: string
        }
        Returns: Json
      }
      assistant_client_allowed: {
        Args: { p_client: string; p_workspace: string }
        Returns: boolean
      }
      assistant_client_swaps: {
        Args: { p_client: string; p_workspace: string }
        Returns: Json
      }
      assistant_clients_off: {
        Args: { p_workspace: string }
        Returns: {
          client_id: string
          first_name: string
          last_name: string
        }[]
      }
      assistant_create_workout: {
        Args: {
          p_date: string
          p_doc: Json
          p_targets: Json
          p_workspace: string
        }
        Returns: Json
      }
      assistant_end_meal_plan: {
        Args: {
          p_assignment: string
          p_client: string
          p_last_day: string
          p_workspace: string
        }
        Returns: Json
      }
      assistant_ids_off: {
        Args: { p_ids: string[]; p_workspace: string }
        Returns: string[]
      }
      assistant_log_call: {
        Args: {
          p_cache_read: number
          p_cache_write: number
          p_call_no: number
          p_input: number
          p_micro_usd: number
          p_output: number
          p_question: string
          p_stop: string
        }
        Returns: undefined
      }
      assistant_meal_clients: {
        Args: { p_clients: string[]; p_workspace: string }
        Returns: {
          cannot_eat: string[]
          cannot_eat_own: string[]
          client_id: string
          diet: string[]
          leave_out: string[]
          leave_out_own: string[]
          mark: string
          min_calories: number
          runs: Json
        }[]
      }
      assistant_meal_foods: {
        Args: { p_names: string[]; p_workspace: string }
        Returns: {
          asked: string
          carbs_g: number
          fat_g: number
          food_id: string
          kcal: number
          name: string
          own: boolean
          protein_g: number
          serving_label: string
          version_id: string
        }[]
      }
      assistant_meal_recipes: {
        Args: { p_workspace: string }
        Returns: {
          carbs_g: number
          categories: string[]
          fat_g: number
          ingredients: Json
          kcal: number
          name: string
          protein_g: number
          recipe_id: string
          version_id: string
        }[]
      }
      assistant_my_units: { Args: { p_workspace: string }; Returns: Json }
      assistant_quota: {
        Args: { p_coach: string; p_workspace: string }
        Returns: Json
      }
      assistant_reaches_me: { Args: never; Returns: boolean }
      assistant_read_clients: {
        Args: { p_workspace: string }
        Returns: {
          client_id: string
          first_name: string
          joined_at: string
          last_name: string
        }[]
      }
      assistant_read_finished: {
        Args: { p_since: string; p_workspace: string }
        Returns: {
          client_id: string
          finished_at: string
        }[]
      }
      assistant_read_inbox: {
        Args: { p_workspace: string }
        Returns: {
          client_id: string
          last_from_client: boolean
          last_message_at: string
          unread: number
        }[]
      }
      assistant_read_messages: {
        Args: { p_client: string; p_limit: number; p_workspace: string }
        Returns: {
          body: string
          from_client: boolean
          sent_at: string
        }[]
      }
      assistant_read_week: {
        Args: {
          p_client: string
          p_from: string
          p_to: string
          p_workspace: string
        }
        Returns: {
          done: boolean
          name: string
          scheduled_on: string
        }[]
      }
      assistant_refund_call: { Args: { p_call: string }; Returns: boolean }
      assistant_save_chat: {
        Args: {
          p_clients: string[]
          p_messages: Json
          p_new: boolean
          p_note: string
          p_tainted: boolean
          p_thread: string
          p_title: string
          p_workspace: string
        }
        Returns: Json
      }
      assistant_send_feedback: {
        Args: {
          p_kind: string
          p_question?: string
          p_reason?: string
          p_thumb: string
          p_workspace: string
        }
        Returns: undefined
      }
      assistant_set_calories: {
        Args: {
          p_calories: number
          p_checked: boolean
          p_client: string
          p_mark: string
          p_workspace: string
        }
        Returns: Json
      }
      assistant_set_client_swaps: {
        Args: { p_client: string; p_on: boolean; p_workspace: string }
        Returns: Json
      }
      assistant_set_my_units: {
        Args: {
          p_distance: string
          p_mark: string
          p_weight: string
          p_workspace: string
        }
        Returns: Json
      }
      assistant_set_temporary_goal: {
        Args: {
          p_calories: number
          p_checked: boolean
          p_client: string
          p_ends_on: string
          p_mark: string
          p_starts_on: string
          p_workspace: string
        }
        Returns: Json
      }
      assistant_set_week_plan: {
        Args: {
          p_checked: boolean
          p_client: string
          p_extra_carbs_g: number
          p_high_days: number[]
          p_mark: string
          p_starts_on: string
          p_workspace: string
        }
        Returns: Json
      }
      assistant_settings_client: {
        Args: { p_client: string; p_workspace: string }
        Returns: Json
      }
      assistant_settle_call: {
        Args: { p_call: string; p_micro_usd: number }
        Returns: boolean
      }
      assistant_start_call: {
        Args: {
          p_coach: string
          p_reserve_micro_usd: number
          p_workspace: string
        }
        Returns: Json
      }
      assistant_swaps_on_for_all: {
        Args: { p_mark: string; p_new_clients: boolean; p_workspace: string }
        Returns: Json
      }
      assistant_swaps_overview: { Args: { p_workspace: string }; Returns: Json }
      assistant_take_call: {
        Args: { p_coach: string; p_workspace: string }
        Returns: string
      }
      assistant_take_chat_notices: {
        Args: { p_workspace: string }
        Returns: Json
      }
      attach_client_form: {
        Args: { p_client: string; p_form: string }
        Returns: boolean
      }
      attach_in_person_assessment: {
        Args: { p_assessment: string; p_client: string }
        Returns: string
      }
      auto_finish_stale_logs: { Args: never; Returns: number }
      automation_audience_preview: {
        Args: { p_key: string; p_workspace_id: string }
        Returns: Json
      }
      award_bonus_queue_version: {
        Args: { p_client_id: string; p_workspace_id: string }
        Returns: string
      }
      award_bonus_sticker_key: { Args: { p_result: Json }; Returns: string }
      award_catchup: { Args: never; Returns: number }
      award_has_bonus_sticker: { Args: { p_result: Json }; Returns: boolean }
      award_history_version: {
        Args: { p_client_id: string; p_workspace_id: string }
        Returns: string
      }
      award_inputs: { Args: { p_log_id: string }; Returns: Json }
      billing_apply: {
        Args: {
          p_event_id: string
          p_facts: Json
          p_intent: string
          p_ws: string
        }
        Returns: Json
      }
      billing_cancel_failed:
        | { Args: { p_request: string }; Returns: string }
        | { Args: { p_reason: string; p_request: string }; Returns: string }
      billing_cancel_open: {
        Args: { p_user: string; p_ws: string }
        Returns: Json
      }
      billing_check_save: {
        Args: {
          p_admin: string
          p_answer: string
          p_plan_id?: string
          p_status?: string
          p_subscription_id: string
        }
        Returns: Json
      }
      billing_check_target: {
        Args: { p_admin: string; p_subscription_id: string }
        Returns: Json
      }
      billing_checkout_plan: {
        Args: { p_plan_id: string; p_subscription_id: string }
        Returns: undefined
      }
      billing_checkout_prepare: {
        Args: {
          p_interval: Database["public"]["Enums"]["billing_interval"]
          p_tier: Database["public"]["Enums"]["billing_tier"]
          p_user: string
          p_ws: string
        }
        Returns: Json
      }
      billing_checkout_record:
        | {
            Args: {
              p_interval: Database["public"]["Enums"]["billing_interval"]
              p_subscription_id: string
              p_tier: Database["public"]["Enums"]["billing_tier"]
              p_user: string
              p_ws: string
            }
            Returns: string
          }
        | {
            Args: {
              p_amount_minor: number
              p_consent_version: string
              p_currency: string
              p_interval: Database["public"]["Enums"]["billing_interval"]
              p_subscription_id: string
              p_tier: Database["public"]["Enums"]["billing_tier"]
              p_user: string
              p_ws: string
            }
            Returns: string
          }
        | {
            Args: {
              p_amount_minor: number
              p_consent_version: string
              p_currency: string
              p_first_payment_at: string
              p_interval: Database["public"]["Enums"]["billing_interval"]
              p_subscription_id: string
              p_tier: Database["public"]["Enums"]["billing_tier"]
              p_user: string
              p_ws: string
            }
            Returns: string
          }
      billing_client_activity: {
        Args: { p_ws: string }
        Returns: {
          client_id: string
          last_active_at: string
        }[]
      }
      billing_email_retry: { Args: { p_id: string }; Returns: undefined }
      billing_email_sent: { Args: { p_id: string }; Returns: undefined }
      billing_enforce_dry_run: {
        Args: never
        Returns: {
          active_clients: number
          client_limit: number
          open_invites: number
          status: Database["public"]["Enums"]["billing_status"]
          workspace_id: string
          workspace_name: string
          would_pause: string[]
          would_pause_names: string[]
        }[]
      }
      billing_live_readiness: {
        Args: never
        Returns: {
          problem: string
        }[]
      }
      billing_rebalance: { Args: { p_ws: string }; Returns: undefined }
      billing_reconcile_dispatch: { Args: never; Returns: undefined }
      billing_retry_dispatch: { Args: never; Returns: undefined }
      billing_trial_dispatch: { Args: never; Returns: undefined }
      birth_dates: {
        Args: { p_people: string[] }
        Returns: {
          date_of_birth: string
          person_id: string
        }[]
      }
      build_community_card: {
        Args: { p_author_id: string; p_card: Json; p_workspace_id: string }
        Returns: Json
      }
      cache_external_food: { Args: { p_payload: Json }; Returns: string }
      can_access_coach_meal_photo: {
        Args: { p_name: string; p_write: boolean }
        Returns: boolean
      }
      can_access_coaching_logo: { Args: { p_name: string }; Returns: boolean }
      can_access_exercise_override_photo: {
        Args: { p_action: string; p_name: string }
        Returns: boolean
      }
      can_access_meal_photo: {
        Args: { p_name: string; p_write: boolean }
        Returns: boolean
      }
      can_access_message_image: {
        Args: { p_name: string; p_write: boolean }
        Returns: boolean
      }
      can_access_recipe_photo: {
        Args: { p_name: string; p_write: boolean }
        Returns: boolean
      }
      can_block_in_community: {
        Args: { p_user_id: string; p_workspace_id: string }
        Returns: boolean
      }
      can_delete_progress_photo_file: {
        Args: { p_name: string }
        Returns: boolean
      }
      can_post_group: { Args: { p_group_id: string }; Returns: boolean }
      can_post_to_conversation: {
        Args: { p_conversation_id: string }
        Returns: boolean
      }
      can_read_community_image: { Args: { p_name: string }; Returns: boolean }
      can_read_conversation: {
        Args: { p_conversation_id: string }
        Returns: boolean
      }
      can_read_group: { Args: { p_group_id: string }; Returns: boolean }
      can_read_group_icon: { Args: { p_name: string }; Returns: boolean }
      can_read_group_image: { Args: { p_name: string }; Returns: boolean }
      can_read_profile: { Args: { p_user: string }; Returns: boolean }
      can_read_progress_photo_file: {
        Args: { p_name: string }
        Returns: boolean
      }
      can_see_person: { Args: { p_user: string }; Returns: boolean }
      can_upload_community_image: { Args: { p_name: string }; Returns: boolean }
      can_upload_group_icon: { Args: { p_name: string }; Returns: boolean }
      can_upload_group_image: { Args: { p_name: string }; Returns: boolean }
      can_upload_progress_photo: { Args: { p_name: string }; Returns: boolean }
      can_view_community: { Args: { p_community_id: string }; Returns: boolean }
      chat_quote_snippet: { Args: { p_body: string }; Returns: string }
      chat_quote_thumb: { Args: { p_path: string }; Returns: string }
      chat_report_earlier_words: {
        Args: { p_report_id: string }
        Returns: {
          body: string
          replaced_at: string
        }[]
      }
      choose_active_clients: {
        Args: { p_active: string[]; p_ws: string }
        Returns: undefined
      }
      claim_billing_emails: {
        Args: never
        Returns: {
          active_clients: number
          amount_minor: number
          cancelled_at: string
          card_last4: string
          card_network: string
          currency: string
          email: string
          email_key: string
          first_name: string
          id: string
          kind: string
          method: string
          paid_at: string
          paid_until: string
          payment_id: string
          period_end: string
          period_start: string
          plan_interval: Database["public"]["Enums"]["billing_interval"]
          plan_tier: Database["public"]["Enums"]["billing_tier"]
          renews_amount_minor: number
          renews_at: string
          timezone: string
        }[]
      }
      claim_billing_events_for_retry: {
        Args: { p_limit?: number }
        Returns: {
          attempts: number
          event_type: string
          payload: Json
          razorpay_event_id: string
          received_at: string
        }[]
      }
      claim_billing_reconcile: {
        Args: { p_limit?: number }
        Returns: {
          current_period_end: string
          status: string
          subscription_id: string
          workspace_id: string
        }[]
      }
      claim_billing_running: {
        Args: { p_limit?: number }
        Returns: {
          subscription_id: string
          workspace_id: string
        }[]
      }
      claim_billing_unended: {
        Args: { p_limit?: number }
        Returns: {
          subscription_id: string
          workspace_id: string
        }[]
      }
      claim_invites: {
        Args: never
        Returns: {
          workspace_id: string
          workspace_name: string
        }[]
      }
      claim_push_batch: {
        Args: { p_limit?: number }
        Returns: {
          attempts: number
          body: string | null
          claimed_until: string | null
          created_at: string
          data: Json
          group_key: string
          id: string
          last_error: string | null
          not_before: string
          outcome: string | null
          sent_at: string | null
          title: string | null
          type: string
          user_id: string
          workspace_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "push_outbox"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_trial_emails: {
        Args: never
        Returns: {
          about: string
          email: string
          first_name: string
          kind: string
          timezone: string
          workspace_id: string
        }[]
      }
      clear_meal_plan_choice: {
        Args: { p_assignment_id: string; p_day: string; p_slot: string }
        Returns: undefined
      }
      clear_my_food_notes: {
        Args: { p_workspace_id: string }
        Returns: undefined
      }
      clear_planned_swap: { Args: { p_workout_id: string }; Returns: undefined }
      client_notifications_on: {
        Args: { p_client: string; p_workspace: string }
        Returns: boolean
      }
      client_today: {
        Args: { p_client: string; p_workspace: string }
        Returns: string
      }
      client_zone: {
        Args: { p_client: string; p_workspace: string }
        Returns: string
      }
      clients_needing_update: {
        Args: { p_client_ids: string[]; p_workspace_id: string }
        Returns: string[]
      }
      coach_home_overview: {
        Args: {
          p_from: string
          p_to: string
          p_tz: string
          p_workspace: string
        }
        Returns: {
          active_clients: number
          done_workouts: number
          due_workouts: number
          forms_returned: number
          forms_sent: number
          new_prs: number
          paused_clients: number
        }[]
      }
      coach_inbox: {
        Args: { p_workspace: string }
        Returns: {
          client_id: string
          client_name: string
          conversation_id: string
          last_body: string
          last_deleted: boolean
          last_image_paths: string[]
          last_message_at: string
          last_sender_id: string
          unread: number
        }[]
      }
      coach_inbox_unread: { Args: { p_workspace: string }; Returns: number }
      coach_last_results: {
        Args: { p_client_id: string; p_exercise_ids: string[] }
        Returns: {
          actual_distance_m: number
          actual_duration_s: number
          actual_reps: number
          actual_weight_kg: number
          exercise_id: string
          finished_at: string
          position: number
          set_type: Database["public"]["Enums"]["set_type"]
          target_weight_kg: number
        }[]
      }
      coach_locked_workspaces: { Args: never; Returns: string[] }
      coach_meal_log_counts: {
        Args: { p_workspace_id: string }
        Returns: {
          coach_meal_id: string
          logged: number
        }[]
      }
      coach_person_locked: {
        Args: { p_locked: string[]; p_user: string }
        Returns: boolean
      }
      coach_save_workout_log: {
        Args: { p_client_id: string; p_doc: Json }
        Returns: Json
      }
      coach_security_bump_epoch: {
        Args: { p_keep_session?: string; p_user_id: string }
        Returns: number
      }
      coach_security_note_failure: {
        Args: { p_kind: string; p_user_id: string }
        Returns: string
      }
      coach_security_take_attempt: {
        Args: { p_user_id: string }
        Returns: number
      }
      coach_security_take_email_send: {
        Args: { p_user_id: string }
        Returns: boolean
      }
      coach_session_ok: { Args: never; Returns: boolean }
      coach_storage_path_open: {
        Args: { p_bucket: string; p_locked: string[]; p_name: string }
        Returns: boolean
      }
      community_likes_to_reactions: { Args: never; Returns: undefined }
      community_member_count: {
        Args: { p_community_id: string }
        Returns: number
      }
      community_recipe_lines: { Args: { p_share_id: string }; Returns: Json }
      community_recipe_reshare_blocked: {
        Args: { p_recipe: string }
        Returns: boolean
      }
      copy_client_workout: {
        Args: {
          p_client_id: string
          p_date: string
          p_new_id: string
          p_source: string
        }
        Returns: string
      }
      copy_program_week: {
        Args: {
          p_from: number
          p_ids: string[]
          p_program_id: string
          p_to: number[]
        }
        Returns: {
          day: number
          id: string
          position: number
          week: number
          workout_id: string
        }[]
      }
      copy_workout: {
        Args: {
          p_assignment: string
          p_client: string
          p_date: string
          p_new_id: string
          p_source: string
        }
        Returns: string
      }
      copy_workout_children: {
        Args: { p_source: string; p_target: string }
        Returns: undefined
      }
      correct_workout_log: {
        Args: { p_log_id: string; p_sets: Json }
        Returns: number
      }
      create_client_workout: {
        Args: {
          p_client_id: string
          p_date: string
          p_doc: Json
          p_workspace_id: string
        }
        Returns: string
      }
      create_client_workout_row: {
        Args: {
          p_client_id: string
          p_date: string
          p_id: string
          p_name: string
          p_notes: string
          p_workspace_id: string
        }
        Returns: undefined
      }
      create_community_post: {
        Args: {
          p_body: string
          p_card?: Json
          p_community_id: string
          p_id: string
          p_images?: Json
        }
        Returns: string
      }
      create_group_chat: {
        Args: {
          p_client_ids?: string[]
          p_name: string
          p_workspace_id: string
        }
        Returns: string
      }
      delete_meal_item: { Args: { p_item_id: string }; Returns: undefined }
      delete_my_client_flag: { Args: { p_flag_id: string }; Returns: boolean }
      delete_my_metric: { Args: { p_id: string }; Returns: number }
      delete_own_group_message: {
        Args: { p_message_id: string }
        Returns: undefined
      }
      delete_own_message: { Args: { p_message_id: string }; Returns: undefined }
      delete_progress_photo: { Args: { p_id: string }; Returns: string[] }
      detach_client_form: { Args: { p_form: string }; Returns: boolean }
      detach_in_person_assessment: {
        Args: { p_assessment: string }
        Returns: boolean
      }
      document_path_client: { Args: { name: string }; Returns: string }
      document_path_workspace: { Args: { name: string }; Returns: string }
      duplicate_program: {
        Args: { p_name: string; p_new_id: string; p_program_id: string }
        Returns: string
      }
      edit_community_comment: {
        Args: { p_body: string; p_comment_id: string }
        Returns: string
      }
      edit_group_message: {
        Args: { p_body: string; p_message_id: string }
        Returns: undefined
      }
      edit_message: {
        Args: { p_body: string; p_message_id: string }
        Returns: undefined
      }
      end_meal_plan: {
        Args: { p_assignment_id: string; p_last_day: string }
        Returns: undefined
      }
      end_nutrition_temp_goal: {
        Args: { p_ends_on?: string; p_id: string }
        Returns: undefined
      }
      exercise_usable_in: { Args: { ex: string; ws: string }; Returns: boolean }
      finish_assessment: {
        Args: { p_assessment_id: string; p_overall: number; p_scores: Json }
        Returns: undefined
      }
      finish_push_batch: {
        Args: { p_dead_tokens: string[]; p_results: Json }
        Returns: undefined
      }
      first_meal_amounts: { Args: { p_meal_ids: string[] }; Returns: Json }
      form_doc_ok: { Args: { p_doc: Json }; Returns: boolean }
      get_food_search_cache: {
        Args: { p_page: number; p_q: string }
        Returns: {
          fetched_at: string
          response: Json
        }[]
      }
      get_invite_preview: {
        Args: { token: string }
        Returns: {
          email: string
          first_name: string
          full_name: string
          last_name: string
          status: string
          workspace_name: string
        }[]
      }
      get_my_coach: {
        Args: never
        Returns: {
          coach_name: string
        }[]
      }
      get_my_coach_profile: {
        Args: never
        Returns: {
          avatar_path: string
          bio: string
          business_name: string
          coach_name: string
          updated_at: string
        }[]
      }
      get_or_create_conversation: {
        Args: { p_client_id: string }
        Returns: string
      }
      get_profile_card: {
        Args: { p_community_id: string; p_user_id: string }
        Returns: Json
      }
      give_any_time_a_day: {
        Args: { p_date: string; p_item_id: string; p_new_id: string }
        Returns: string
      }
      give_back_invite_quota: {
        Args: { p_email: string; p_workspace_id: string }
        Returns: undefined
      }
      give_back_site_form_quota: {
        Args: { p_email: string; p_form: string; p_visitor: string }
        Returns: undefined
      }
      give_progress_photo_consent: {
        Args: { p_workspace_id: string }
        Returns: string
      }
      group_icon_files_to_prune: {
        Args: { p_limit?: number }
        Returns: string[]
      }
      group_member_profiles: {
        Args: { p_group_id: string }
        Returns: {
          avatar_path: string
          display_name: string
          role: string
          user_id: string
        }[]
      }
      group_message_reply_quotes: {
        Args: { p_message_ids: string[] }
        Returns: {
          has_photo: boolean
          message_id: string
          reply_to_id: string
          sender_id: string
          snippet: string
          state: string
          thumb_path: string
        }[]
      }
      group_photo_files_to_prune: {
        Args: { p_limit?: number }
        Returns: string[]
      }
      group_unread_counts: {
        Args: never
        Returns: {
          group_id: string
          unread: number
        }[]
      }
      hand_back_workout_log: { Args: { p_log_id: string }; Returns: Json }
      has_blocked: {
        Args: { p_user_id: string; p_workspace_id: string }
        Returns: boolean
      }
      has_progress_photos: {
        Args: { p_workspace_id: string }
        Returns: boolean
      }
      insights_clients: {
        Args: { p_job: string; p_workspace_id: string }
        Returns: Json
      }
      insights_dispatch: {
        Args: { p_job: string; p_now?: string }
        Returns: number
      }
      insights_inputs: {
        Args: {
          p_client_ids: string[]
          p_from: string
          p_to: string
          p_workspace_id: string
        }
        Returns: Json
      }
      invite_for_join: {
        Args: { token: string }
        Returns: {
          email: string
          first_name: string
          invite_id: string
          last_name: string
          status: string
          user_confirmed: boolean
          user_id: string
          user_is_coach: boolean
          workspace_id: string
          workspace_name: string
        }[]
      }
      is_client_in: { Args: { uid: string; ws: string }; Returns: boolean }
      is_coach_anywhere: { Args: never; Returns: boolean }
      is_coach_of: { Args: { ws: string }; Returns: boolean }
      is_group_admin: { Args: { p_group_id: string }; Returns: boolean }
      is_library_workout_of: {
        Args: { w: string; ws: string }
        Returns: boolean
      }
      is_member_of: { Args: { ws: string }; Returns: boolean }
      is_system_write: { Args: never; Returns: boolean }
      is_visible_in_community: { Args: { p_user: string }; Returns: boolean }
      join_confirmed_coach: {
        Args: { p_token?: string; p_workspace_id?: string }
        Returns: {
          outcome: string
          workspace_id: string
          workspace_name: string
        }[]
      }
      json_number_ok: {
        Args: {
          hi: number
          lo: number
          lo_exclusive?: boolean
          whole: boolean
          x: Json
        }
        Returns: boolean
      }
      last_results: {
        Args: { p_exercise_ids: string[] }
        Returns: {
          actual_distance_m: number
          actual_duration_s: number
          actual_incline_pct: number
          actual_level: number
          actual_reps: number
          actual_weight_kg: number
          exercise_id: string
          finished_at: string
          position: number
          set_type: Database["public"]["Enums"]["set_type"]
          target_weight_kg: number
        }[]
      }
      latest_coach_scans: {
        Args: { p_workspace_id: string }
        Returns: {
          client_id: string
          measured_on: string
        }[]
      }
      leave_group_chat: { Args: { p_group_id: string }; Returns: undefined }
      live_sync_backfill_copies: { Args: never; Returns: number }
      live_sync_program: { Args: { p_program_id: string }; Returns: number }
      log_planned_item: {
        Args: {
          p_assignment_id: string
          p_day: string
          p_eaten_at?: string
          p_meal_id: string
          p_plan_item_id: string
          p_slot?: string
        }
        Returns: string
      }
      log_set_on_other_exercise: {
        Args: {
          p_completed_at: string
          p_exercise_id: string
          p_set_id: string
          p_swapped_from: Json
        }
        Returns: boolean
      }
      lookup_members_by_email: {
        Args: { emails: string[] }
        Returns: {
          email: string
          role: Database["public"]["Enums"]["member_role"]
          user_id: string
          workspace_id: string
        }[]
      }
      mark_coach_notifications_read: {
        Args: { p_client?: string; p_ids?: string[]; p_workspace?: string }
        Returns: number
      }
      mark_community_notifications_read: { Args: never; Returns: undefined }
      mark_conversation_read: {
        Args: { p_conversation_id: string }
        Returns: undefined
      }
      mark_food_notes_seen: {
        Args: {
          p_client_id: string
          p_updated_at?: string
          p_workspace_id: string
        }
        Returns: undefined
      }
      mark_group_read: { Args: { p_group_id: string }; Returns: undefined }
      meal_plan_recipe_book: {
        Args: { p_assignment_id: string }
        Returns: {
          carbs_g: number
          categories: string[]
          cook_minutes: number
          description: string
          fat_g: number
          grams_per_serving: number
          kcal: number
          name: string
          photo_thumb_path: string
          prep_minutes: number
          protein_g: number
          recipe_id: string
          shared: boolean
          version_id: string
        }[]
      }
      message_image_conversation: { Args: { p_name: string }; Returns: string }
      message_photo_files_to_prune: {
        Args: { p_limit?: number }
        Returns: string[]
      }
      message_reply_quotes: {
        Args: { p_message_ids: string[] }
        Returns: {
          has_photo: boolean
          message_id: string
          reply_to_id: string
          sender_id: string
          snippet: string
          state: string
          thumb_path: string
        }[]
      }
      metric_layout_keys_valid: { Args: { p_keys: string[] }; Returns: boolean }
      move_added_workout: {
        Args: { p_day: string; p_id: string }
        Returns: undefined
      }
      move_invite_email: {
        Args: { p_email: string; p_invite_id: string }
        Returns: undefined
      }
      my_access: { Args: never; Returns: Json }
      my_assistant_choices: {
        Args: never
        Returns: {
          allowed: boolean
          decided: boolean
          workspace_id: string
        }[]
      }
      my_assistant_workspace: { Args: never; Returns: string }
      my_automation_nudges: {
        Args: never
        Returns: {
          body: string
          created_at: string
          id: string
          key: string
          title: string
          workout_id: string
        }[]
      }
      my_billing: { Args: { p_ws: string }; Returns: Json }
      my_billing_invoices: {
        Args: { p_ws: string }
        Returns: {
          amount_minor: number
          buyer_gstin: string
          buyer_name: string
          cgst_minor: number
          currency: string
          fy: string
          id: string
          igst_minor: number
          is_test: boolean
          issued_at: string
          number: string
          place_of_supply: string
          sgst_minor: number
          taxable_minor: number
          workspace_name: string
        }[]
      }
      my_billing_payments: {
        Args: { p_ws: string }
        Returns: {
          amount_minor: number
          card_last4: string
          card_network: string
          currency: string
          id: string
          invoice_id: string
          invoice_number: string
          method: string
          paid_at: string
          status: string
        }[]
      }
      my_blocked_people: { Args: never; Returns: string[] }
      my_client_flags: {
        Args: { p_workspace_id: string }
        Returns: {
          added_by_me: boolean
          added_by_name: string
          client_note: string
          created_at: string
          id: string
          region: string
          resolved_on: string
          side: string
          since: string
          status: string
          type: string
        }[]
      }
      my_client_today: { Args: { p_workspace: string }; Returns: string }
      my_client_workspaces: { Args: never; Returns: string[] }
      my_coach_workspaces: { Args: never; Returns: string[] }
      my_community_recipes: { Args: never; Returns: string[] }
      my_group_avatar_files: { Args: never; Returns: string[] }
      my_group_ids: { Args: never; Returns: string[] }
      my_group_people: { Args: never; Returns: string[] }
      my_i1_card_switches: { Args: never; Returns: Json }
      my_locked_workspaces: { Args: never; Returns: string[] }
      my_metric_layout: { Args: { p_workspace: string }; Returns: Json }
      my_pending_invite: {
        Args: never
        Returns: {
          workspace_id: string
          workspace_name: string
        }[]
      }
      my_readable_conversations: { Args: never; Returns: string[] }
      my_referral_code: { Args: { p_ws: string }; Returns: string }
      my_referral_credits: {
        Args: { p_ws: string }
        Returns: {
          applied_at: string
          earned_at: string
          expires_at: string
          id: string
          period_end_after: string
          source: string
          status: string
        }[]
      }
      my_referrals: {
        Args: { p_ws: string }
        Returns: {
          display_name: string
          id: string
          signed_up_at: string
          stage: string
        }[]
      }
      my_removal: {
        Args: never
        Returns: {
          removed_at: string
          workspace_name: string
        }[]
      }
      my_viewable_communities: { Args: never; Returns: string[] }
      my_workspaces: { Args: never; Returns: string[] }
      new_stickers_on: { Args: never; Returns: boolean }
      one_sticker_applies: { Args: { p_finished_at: string }; Returns: boolean }
      one_sticker_cutoff: { Args: never; Returns: string }
      pick_from_recipe_book: {
        Args: {
          p_assignment_id: string
          p_day: string
          p_picks: Json
          p_plan_item_id: string
        }
        Returns: string
      }
      pin_form: {
        Args: { p_at?: number; p_template: string; p_workspace: string }
        Returns: undefined
      }
      preview_community_card: {
        Args: { p_card: Json; p_community_id: string }
        Returns: Json
      }
      profile_sexes: {
        Args: { p_people: string[] }
        Returns: {
          person_id: string
          sex: string
        }[]
      }
      progression_history: {
        Args: { p_exercise_ids: string[]; p_workout_id: string }
        Returns: {
          actual_reps: number
          actual_weight_kg: number
          completed: boolean
          exercise_id: string
          primary_muscles: string[]
          session: number
          set_type: Database["public"]["Enums"]["set_type"]
        }[]
      }
      push_badge_count: { Args: { p_user: string }; Returns: number }
      push_cleanup: { Args: never; Returns: undefined }
      push_dispatch: { Args: { p_job: string }; Returns: undefined }
      push_reminder_candidates: {
        Args: never
        Returns: {
          last_reminder_at: string
          prefs: Json
          time_zone: string
          user_id: string
          workout_count: number
          workout_id: string
          workout_name: string
          workspace_id: string
        }[]
      }
      push_user_context: {
        Args: { p_user_ids: string[] }
        Returns: {
          android_builds: number[]
          android_tokens: string[]
          badge: number
          builds: number[]
          prefs: Json
          time_zone: string
          tokens: string[]
          user_id: string
        }[]
      }
      put_food_search_cache: {
        Args: { p_page: number; p_q: string; p_response: Json }
        Returns: undefined
      }
      queue_live_sync: { Args: { p_program_id: string }; Returns: undefined }
      readable_people: { Args: never; Returns: string[] }
      recent_exercises_for_client: {
        Args: { p_limit?: number }
        Returns: {
          exercise_id: string
          last_used: string
        }[]
      }
      recent_exercises_for_coach: {
        Args: { p_limit?: number }
        Returns: {
          exercise_id: string
          last_used: string
        }[]
      }
      recipe_food_names: {
        Args: { p_version_ids: string[]; p_workspace_id: string }
        Returns: {
          detail: string
          short_name: string
          version_id: string
        }[]
      }
      recipe_photo_files_to_prune: {
        Args: { p_limit?: number }
        Returns: string[]
      }
      recipe_source_line: { Args: { p_recipe: string }; Returns: string }
      reclaim_workout_log: { Args: { p_log_id: string }; Returns: Json }
      record_agreements_for: {
        Args: { p_agreements: Json; p_source: string; p_user_id: string }
        Returns: undefined
      }
      register_push_device: {
        Args: {
          p_app_build?: number
          p_app_version: string
          p_platform?: string
          p_secret?: string
          p_token: string
        }
        Returns: undefined
      }
      remove_added_workout: { Args: { p_id: string }; Returns: undefined }
      remove_client: {
        Args: { p_user_id: string; p_workspace_id: string }
        Returns: undefined
      }
      remove_community_member: {
        Args: { p_community_id: string; p_user_id: string }
        Returns: undefined
      }
      remove_community_recipe: { Args: { p_id: string }; Returns: undefined }
      remove_group_member: {
        Args: { p_group_id: string; p_user_id: string }
        Returns: undefined
      }
      remove_group_message: { Args: { p_id: string }; Returns: undefined }
      rename_group_chat: {
        Args: { p_group_id: string; p_name: string }
        Returns: undefined
      }
      rename_invite: {
        Args: { p_first_name: string; p_invite_id: string; p_last_name: string }
        Returns: undefined
      }
      replace_analytics_internal_hashes: {
        Args: { p_hashes: string[] }
        Returns: number
      }
      report_community_content: {
        Args: {
          p_comment_id?: string
          p_note?: string
          p_post_id?: string
          p_reason: string
        }
        Returns: string
      }
      report_community_recipe: {
        Args: { p_note?: string; p_reason: string; p_share: string }
        Returns: string
      }
      report_group_message: {
        Args: { p_id: string; p_note?: string; p_reason: string }
        Returns: string
      }
      request_workout_hand_back: { Args: { p_log_id: string }; Returns: Json }
      reserve_invite_seat: {
        Args: {
          p_cas?: boolean
          p_created_by?: string
          p_email: string
          p_expect_sent_at?: string
          p_expires_at: string
          p_first_name?: string
          p_last_name?: string
          p_token_hash: string
          p_ws: string
        }
        Returns: string
      }
      resolve_chat_report: {
        Args: { p_report_id: string; p_resolution: string }
        Returns: undefined
      }
      resolve_community_report: {
        Args: { p_report_id: string; p_resolution: string }
        Returns: undefined
      }
      restore_community_member: {
        Args: { p_community_id: string; p_user_id: string }
        Returns: undefined
      }
      restore_week_plan_from_history: {
        Args: { p_history_id: string }
        Returns: string
      }
      review_nutrition_goal_change: {
        Args: { p_action: string; p_change_id: string }
        Returns: undefined
      }
      revoke_progress_photo_consent: {
        Args: { p_workspace_id: string }
        Returns: string[]
      }
      save_assessment_picks: {
        Args: { p_assessment_id: string; p_picks: Json }
        Returns: undefined
      }
      save_assessment_review: {
        Args: { p_assessment_id: string; p_checks: Json; p_marks: Json }
        Returns: undefined
      }
      save_assessment_test: {
        Args: {
          p_discomfort_left: boolean
          p_discomfort_right: boolean
          p_expected_revision?: number
          p_follow_ups: Json
          p_measures: Json
          p_note: string
          p_results: Json
          p_score: number
          p_status: string
          p_test_id: string
          p_type_done: string
        }
        Returns: number
      }
      save_automation_instance: {
        Args: {
          p_client_id: string
          p_deliver_card?: boolean
          p_deliver_push?: boolean
          p_key: string
          p_name: string
          p_params?: Json
          p_source_insight_id?: string
          p_status: string
          p_wording?: Json
          p_workspace_id: string
        }
        Returns: undefined
      }
      save_automation_setting: {
        Args: {
          p_client_id: string
          p_enabled: boolean
          p_key: string
          p_params?: Json
          p_wording?: Json
          p_workspace_id: string
        }
        Returns: undefined
      }
      save_body_measurement: { Args: { p: Json }; Returns: string }
      save_changed_recipe: {
        Args: {
          p_ingredients: Json
          p_recipe: Json
          p_share_id?: string
          p_source_recipe?: string
        }
        Returns: Json
      }
      save_checkin_schedule: {
        Args: {
          p_client_id: string
          p_enabled: boolean
          p_every_weeks: number
          p_local_time: string
          p_template_id: string
          p_weekday: number
          p_workspace_id: string
        }
        Returns: string
      }
      save_client_energy_settings: {
        Args: {
          p_base_factor: number
          p_client_id: string
          p_workspace_id: string
        }
        Returns: undefined
      }
      save_coach_home_prefs: {
        Args: {
          p_collapsed: string[]
          p_from?: string
          p_hidden: string[]
          p_order: string[]
          p_period: Database["public"]["Enums"]["coach_home_period"]
          p_to?: string
          p_workspace: string
        }
        Returns: undefined
      }
      save_coaching_presentation: {
        Args: { p_doc: Json; p_expected_revision: number; p_workspace: string }
        Returns: number
      }
      save_community_recipe: {
        Args: { p_new_id: string; p_photo?: Json; p_share_id: string }
        Returns: Json
      }
      save_corrective_exercise: {
        Args: {
          p_direction: string
          p_each_side: boolean
          p_exercise_id: string
          p_id: string
          p_muscles: Json
          p_reps: number
          p_seconds: number
          p_sets: number
          p_workspace_id: string
        }
        Returns: string
      }
      save_custom_food: { Args: { p_food: Json }; Returns: string }
      save_meal_plan: { Args: { p_plan: Json }; Returns: Json }
      save_metric_layout: {
        Args: {
          p_client?: string
          p_hidden: string[]
          p_order: string[]
          p_workspace: string
        }
        Returns: undefined
      }
      save_my_agreements: {
        Args: { p_agreed_at?: string; p_agreements: Json; p_source: string }
        Returns: undefined
      }
      save_my_client_flag: {
        Args: {
          p_flag_id?: string
          p_note: string
          p_region: string
          p_side: string
          p_since: string
          p_type: string
          p_workspace_id: string
        }
        Returns: string
      }
      save_my_food_notes: {
        Args: {
          p_cannot_eat: string[]
          p_cannot_eat_own: string[]
          p_diet: string[]
          p_diet_own: string[]
          p_leave_out: string[]
          p_leave_out_own: string[]
          p_like_meals: string[]
          p_like_proteins: string[]
          p_weeknight_minutes: number
          p_workspace_id: string
        }
        Returns: undefined
      }
      save_my_metric_prefs: {
        Args: { p_hidden: string[]; p_order: string[]; p_workspace: string }
        Returns: Json
      }
      save_nutrition_calculation: {
        Args: {
          p_calc: Json
          p_client_id: string
          p_goal: Json
          p_note?: string
          p_send: boolean
          p_workspace_id: string
        }
        Returns: string
      }
      save_nutrition_goal_and_week_plan: {
        Args: {
          p_client_id: string
          p_effective_from: string
          p_goal: Json
          p_high_days_from?: string
          p_hints_on?: boolean
          p_manual_high_dates?: string[]
          p_note?: string
          p_plan: Json
          p_positive_on?: boolean
          p_workspace_id: string
        }
        Returns: Json
      }
      save_nutrition_temp_goal: {
        Args: {
          p_calories: number
          p_client_id: string
          p_ends_on: string
          p_high_days_from?: string
          p_id?: string
          p_label?: string
          p_plan?: Json
          p_starts_on: string
          p_workspace_id: string
        }
        Returns: Json
      }
      save_nutrition_week_plan: {
        Args: {
          p_client_id: string
          p_effective_from: string
          p_high_days_from?: string
          p_hints_on?: boolean
          p_manual_high_dates?: string[]
          p_note?: string
          p_plan: Json
          p_positive_on?: boolean
          p_workspace_id: string
        }
        Returns: Json
      }
      save_nutrition_week_plan_days: {
        Args: {
          p_client_id: string
          p_days: Json
          p_effective_from: string
          p_hints_on?: boolean
          p_note?: string
          p_positive_on?: boolean
          p_workspace_id: string
        }
        Returns: string
      }
      save_nutrition_wording: {
        Args: { p_client_id: string; p_lines: Json; p_workspace_id: string }
        Returns: undefined
      }
      save_recipe: {
        Args: { p_ingredients: Json; p_recipe: Json }
        Returns: Json
      }
      save_weekly_drafts: {
        Args: { p_items: Json; p_workspace_id: string }
        Returns: Json
      }
      save_workout: {
        Args: { p_doc: Json; p_workspace_id: string }
        Returns: string
      }
      save_workout_log: { Args: { p_doc: Json }; Returns: Json }
      save_workout_section_types: {
        Args: { p_hidden: string[]; p_names: string[]; p_workspace: string }
        Returns: undefined
      }
      scan_path_client: { Args: { name: string }; Returns: string }
      scan_path_workspace: { Args: { name: string }; Returns: string }
      schedule_workout: {
        Args: {
          p_client_id: string
          p_date: string
          p_new_id: string
          p_workout_id: string
        }
        Returns: string
      }
      search_recipe_foods: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_q: string
          p_workspace_id: string
        }
        Returns: {
          brand: string
          carbs_g: number
          default_serving: string
          detail: string
          fat_g: number
          fiber_g: number
          food_id: string
          grp: string
          kcal: number
          kind: string
          more_total: number
          name: string
          pos: number
          protein_g: number
          servings: Json
          short_name: string
          source_id: string
          version_id: string
        }[]
      }
      search_ref_foods: {
        Args: { p_limit?: number; p_q: string; p_regions?: string[] }
        Returns: {
          brand: string
          carbs_g: number
          fat_g: number
          fiber_g: number
          food_id: string
          kcal: number
          matched: string
          name: string
          protein_g: number
          regions: string[]
          score: number
          servings: Json
          source_id: string
          version_id: string
        }[]
      }
      section_type_names_valid: {
        Args: { p_names: string[] }
        Returns: boolean
      }
      send_broadcast: {
        Args: {
          p_body: string
          p_client_ids: string[]
          p_client_req_id: string
          p_show_label?: boolean
          p_workspace_id: string
        }
        Returns: Json
      }
      set_billing_buyer_details: {
        Args: { p_gstin: string; p_name: string; p_state: string; p_ws: string }
        Returns: undefined
      }
      set_client_required_metrics: {
        Args: { p_client: string; p_required: string[]; p_workspace: string }
        Returns: undefined
      }
      set_coach_meal_audience: {
        Args: { p_audience: string; p_meal_id: string }
        Returns: undefined
      }
      set_community_post_pinned: {
        Args: { p_pinned: boolean; p_post_id: string }
        Returns: undefined
      }
      set_form_pin_order: {
        Args: { p_ids: string[]; p_workspace: string }
        Returns: undefined
      }
      set_group_admin: {
        Args: { p_admin: boolean; p_group_id: string; p_user_id: string }
        Returns: undefined
      }
      set_group_chat_icon: {
        Args: { p_group_id: string; p_path: string }
        Returns: undefined
      }
      set_group_mute: {
        Args: { p_group_id: string; p_until: string }
        Returns: undefined
      }
      set_group_reaction: {
        Args: { p_message_id: string; p_reaction: string }
        Returns: undefined
      }
      set_invite_plan: {
        Args: {
          p_invite_id: string
          p_program_id?: string
          p_start_on?: string
          p_workout_days?: string[]
          p_workout_ids?: string[]
        }
        Returns: number
      }
      set_meal_plan_day: {
        Args: {
          p_assignment_id: string
          p_day: string
          p_items: Json
          p_slot: string
        }
        Returns: Json
      }
      set_message_reaction: {
        Args: { p_message_id: string; p_reaction: string }
        Returns: undefined
      }
      set_my_assistant_choice: {
        Args: { p_allowed: boolean; p_workspace: string }
        Returns: undefined
      }
      set_my_client_flag_healed: {
        Args: { p_flag_id: string; p_healed: boolean; p_on: string }
        Returns: undefined
      }
      set_my_nutrition_goal: {
        Args: {
          p_calories: number
          p_carbs_g: number
          p_fat_g: number
          p_note?: string
          p_protein_g: number
          p_workspace_id: string
        }
        Returns: undefined
      }
      set_nutrition_targets: {
        Args: {
          p_calories: number
          p_carbs_g: number
          p_client_id: string
          p_fat_g: number
          p_protein_g: number
          p_workspace_id: string
        }
        Returns: undefined
      }
      set_planned_swap: {
        Args: {
          p_source_id: string
          p_source_kind: string
          p_workout_id: string
        }
        Returns: {
          client_id: string
          created_at: string
          name: string
          source_id: string
          source_kind: string
          updated_at: string
          workout_id: string
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "planned_swaps"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_program_day_alternates: {
        Args: {
          p_day: number
          p_every_week?: boolean
          p_program_id: string
          p_week: number
          p_workout_ids: string[]
        }
        Returns: number
      }
      set_program_slot_workout: {
        Args: { p_slot_id: string; p_workout_id: string }
        Returns: boolean
      }
      set_program_weeks: {
        Args: { p_program_id: string; p_weeks: number }
        Returns: number
      }
      set_recipe_audience: {
        Args: { p_audience: string; p_recipe_id: string }
        Returns: undefined
      }
      set_required_metrics_for_all: {
        Args: { p_required: string[]; p_workspace: string }
        Returns: number
      }
      set_share_usage: { Args: { p_on: boolean }; Returns: undefined }
      set_shopping_recipe: {
        Args: {
          p_list: string
          p_recipe: string
          p_servings: number
          p_untick: string[]
        }
        Returns: undefined
      }
      set_workout_swap_for_all: {
        Args: { p_new_clients?: boolean; p_on: boolean; p_workspace: string }
        Returns: number
      }
      share_coach_meal: {
        Args: { p_client_ids: string[]; p_meal_id: string }
        Returns: number
      }
      share_community_recipe: {
        Args: { p_body?: string; p_post_id: string; p_recipe: string }
        Returns: {
          author_id: string
          categories: string[] | null
          community_id: string
          cook_minutes: number | null
          cooked_weight_g: number | null
          description: string | null
          fingerprint: string
          how_to: string | null
          how_to_marks: Json | null
          id: string
          ingredients: Json | null
          name: string | null
          numbers: Json | null
          photo_height: number | null
          photo_path: string | null
          photo_thumb_path: string | null
          photo_width: number | null
          post_id: string
          prep_minutes: number | null
          recipe_id: string
          shared_at: string
          source_updated_at: string
          stop_reason: string | null
          stopped_at: string | null
          stopped_by: string | null
          updated_at: string
          workspace_id: string
          yield_servings: number | null
        }
        SetofOptions: {
          from: "*"
          to: "community_recipes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      share_new_workout_any_time: {
        Args: { p_client_id: string; p_doc: Json; p_workspace_id: string }
        Returns: string
      }
      share_new_workout_any_time_row: {
        Args: {
          p_client_id: string
          p_id: string
          p_name: string
          p_notes: string
          p_workspace_id: string
        }
        Returns: undefined
      }
      share_recipe: {
        Args: { p_client_ids: string[]; p_recipe_id: string }
        Returns: number
      }
      share_recipes_and_meals: {
        Args: {
          p_all: boolean
          p_client_ids: string[]
          p_meal_ids: string[]
          p_recipe_ids: string[]
        }
        Returns: Json
      }
      share_workout_any_time: {
        Args: { p_client_id: string; p_new_id: string; p_workout_id: string }
        Returns: string
      }
      shares_workspace_with: { Args: { other: string }; Returns: boolean }
      show_custom_metric_for_all: { Args: { p_id: string }; Returns: undefined }
      signup_check_code: {
        Args: { p_code_hash: string; p_id: string }
        Returns: Json
      }
      signup_complete: {
        Args: { p_id: string; p_user_id: string }
        Returns: string
      }
      signup_result: {
        Args: { p_id: string; p_user_id: string }
        Returns: string
      }
      signup_start: {
        Args: {
          p_business: string
          p_code_hash: string
          p_country: string
          p_email: string
          p_first_name: string
          p_id: string
          p_last_name: string
          p_timezone: string
          p_visitor: string
        }
        Returns: string
      }
      split_full_name: { Args: { name: string }; Returns: string[] }
      start_assessment: {
        Args: {
          p_assessed_on: string
          p_client_id: string
          p_foot_arch_left: string
          p_foot_arch_right: string
          p_new_cycle: boolean
          p_note: string
          p_slot: string
          p_test_keys: string[]
          p_workspace_id: string
        }
        Returns: string
      }
      start_in_person_assessment: {
        Args: {
          p_assessed_on: string
          p_foot_arch_left: string
          p_foot_arch_right: string
          p_note: string
          p_person_name: string
          p_test_keys: string[]
          p_workspace_id: string
        }
        Returns: string
      }
      sticker_set2_on: { Args: never; Returns: boolean }
      stop_community_recipe: { Args: { p_id: string }; Returns: undefined }
      storage_objects_for_user: {
        Args: { p_user: string }
        Returns: {
          bucket_id: string
          name: string
        }[]
      }
      swap_alternate_workout: {
        Args: { p_alternate_id: string; p_workout_id: string }
        Returns: Json
      }
      swap_alternates: {
        Args: { p_workout_ids: string[] }
        Returns: {
          alternate_id: string
          exercise_count: number
          name: string
          position: number
          workout_id: string
        }[]
      }
      swap_client_workout: {
        Args: { p_library_id: string; p_workout_id: string }
        Returns: string
      }
      swap_planned_item: {
        Args: {
          p_assignment_id: string
          p_day: string
          p_plan_item_id: string
          p_slot: string
        }
        Returns: string
      }
      swap_program_days: {
        Args: {
          p_day_a: number
          p_day_b: number
          p_program_id: string
          p_week: number
        }
        Returns: number
      }
      swap_workout_days: {
        Args: { p_day_a: string; p_day_b: string }
        Returns: {
          scheduled_on: string
          workout_id: string
        }[]
      }
      sync_apple_health_metrics: {
        Args: { p_samples: Json; p_workspace_id: string }
        Returns: number
      }
      sync_health_metrics: {
        Args: { p_samples: Json; p_source: string; p_workspace_id: string }
        Returns: number
      }
      take_back_any_time: { Args: { p_item_id: string }; Returns: undefined }
      take_food_search_quota: {
        Args: { p_upstream: string; p_user_id: string }
        Returns: boolean
      }
      take_invite_quota: {
        Args: { p_email: string; p_workspace_id: string }
        Returns: undefined
      }
      take_over_workout_log: { Args: { p_log_id: string }; Returns: Json }
      take_site_form_quota: {
        Args: { p_email: string; p_form: string; p_visitor: string }
        Returns: undefined
      }
      unassign_program: {
        Args: { p_assignment_id: string; p_from_date: string }
        Returns: number
      }
      unclaim_trial_email: {
        Args: { p_about: string; p_kind: string; p_workspace: string }
        Returns: undefined
      }
      unread_notification_client_ids: {
        Args: { p_workspace?: string }
        Returns: string[]
      }
      unregister_push_device: { Args: { p_token: string }; Returns: undefined }
      unshare_coach_meal: {
        Args: { p_client_ids: string[]; p_meal_id: string }
        Returns: number
      }
      unshare_recipe: {
        Args: { p_client_ids: string[]; p_recipe_id: string }
        Returns: number
      }
      untouched_library_copies: { Args: { p_ids: string[] }; Returns: string[] }
      update_community_recipe: {
        Args: { p_id: string }
        Returns: {
          author_id: string
          categories: string[] | null
          community_id: string
          cook_minutes: number | null
          cooked_weight_g: number | null
          description: string | null
          fingerprint: string
          how_to: string | null
          how_to_marks: Json | null
          id: string
          ingredients: Json | null
          name: string | null
          numbers: Json | null
          photo_height: number | null
          photo_path: string | null
          photo_thumb_path: string | null
          photo_width: number | null
          post_id: string
          prep_minutes: number | null
          recipe_id: string
          shared_at: string
          source_updated_at: string
          stop_reason: string | null
          stopped_at: string | null
          stopped_by: string | null
          updated_at: string
          workspace_id: string
          yield_servings: number | null
        }
        SetofOptions: {
          from: "*"
          to: "community_recipes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_meal_item: {
        Args: {
          p_item_id: string
          p_position?: number
          p_quantity: number
          p_serving_label?: string
        }
        Returns: undefined
      }
      update_workspace_name: { Args: { p_name: string }; Returns: undefined }
      upsert_client_insights: {
        Args: { p_items: Json; p_workspace_id: string }
        Returns: Json
      }
      uuid_text_ok: { Args: { t: string }; Returns: boolean }
      valid_substitute_set: { Args: { v: Json }; Returns: boolean }
      valid_substitute_sets: { Args: { p_sets: Json }; Returns: boolean }
      visible_people: { Args: never; Returns: string[] }
      workout_content_hash: { Args: { p_workout: string }; Returns: string }
      workout_is_done: { Args: { p_workout_id: string }; Returns: boolean }
      workout_log_logger: { Args: { p_log_id: string }; Returns: Json }
    }
    Enums: {
      admin_role: "readonly" | "support" | "owner"
      billing_interval: "month" | "year"
      billing_market: "usd" | "inr"
      billing_status:
        | "trialing"
        | "free"
        | "active"
        | "past_due"
        | "lapsed"
        | "cancelled"
        | "comped"
      billing_tier: "free" | "solo" | "pro" | "studio"
      block_kind: "straight" | "superset" | "choice"
      coach_home_period: "7d" | "30d" | "custom"
      log_status: "in_progress" | "completed" | "discarded"
      member_role: "owner" | "staff" | "client"
      set_type: "normal" | "warmup" | "drop"
      tracking_type:
        | "weight_reps"
        | "reps"
        | "time"
        | "distance"
        | "weight_time"
        | "weight"
        | "reps_time"
        | "weight_reps_time"
        | "cardio"
        | "cardio_incline"
        | "cardio_level"
        | "weight_distance"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      admin_role: ["readonly", "support", "owner"],
      billing_interval: ["month", "year"],
      billing_market: ["usd", "inr"],
      billing_status: [
        "trialing",
        "free",
        "active",
        "past_due",
        "lapsed",
        "cancelled",
        "comped",
      ],
      billing_tier: ["free", "solo", "pro", "studio"],
      block_kind: ["straight", "superset", "choice"],
      coach_home_period: ["7d", "30d", "custom"],
      log_status: ["in_progress", "completed", "discarded"],
      member_role: ["owner", "staff", "client"],
      set_type: ["normal", "warmup", "drop"],
      tracking_type: [
        "weight_reps",
        "reps",
        "time",
        "distance",
        "weight_time",
        "weight",
        "reps_time",
        "weight_reps_time",
        "cardio",
        "cardio_incline",
        "cardio_level",
        "weight_distance",
      ],
    },
  },
} as const

