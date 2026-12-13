CREATE TABLE IF NOT EXISTS public.users (
    id text PRIMARY KEY,
    email text,
    full_name text,
    created_at timestamptz DEFAULT now(),
    last_seen_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.user_settings (
    user_id text PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    model_name text,
    fire_confidence real,
    smoke_confidence real,
    iou_threshold real,
    voice_alert_enabled boolean,
    updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.detections (
    job_id text PRIMARY KEY,
    user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    filename text,
    created_at timestamptz DEFAULT now(),
    model_name text,
    fire_detected boolean,
    smoke_detected boolean,
    alert_triggered boolean,
    alert_message text,
    video_url text,
    total_frames int,
    fps real,
    duration_sec real,
    fire_frames int,
    smoke_frames int,
    max_fire_confidence real,
    max_smoke_confidence real,
    first_fire_sec real,
    first_smoke_sec real,
    total_detections int,
    peak_fire_area_ratio real,
    severity_score real,
    severity_level text CHECK (
        severity_level IN ('NONE', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL')
    )
);

CREATE TABLE IF NOT EXISTS public.live_incidents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    started_at timestamptz,
    ended_at timestamptz,
    fire_detected boolean,
    smoke_detected boolean,
    max_fire_confidence real,
    max_smoke_confidence real,
    peak_fire_area_ratio real,
    severity_score real,
    severity_level text,
    location_label text
);

CREATE TABLE IF NOT EXISTS public.activity_logs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id text REFERENCES public.users(id) ON DELETE CASCADE,
    action text NOT NULL,
    details jsonb DEFAULT '{}'::jsonb,
    created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS detections_user_created_at_idx
    ON public.detections (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS live_incidents_user_started_at_idx
    ON public.live_incidents (user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS activity_logs_user_created_at_idx
    ON public.activity_logs (user_id, created_at DESC);

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.detections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE
    ON TABLE public.users, public.user_settings, public.detections,
             public.live_incidents, public.activity_logs
    TO service_role;

GRANT USAGE ON SEQUENCE public.activity_logs_id_seq TO service_role;
