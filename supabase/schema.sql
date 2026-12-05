-- StemCraft Studio — Supabase Schema & Storage Policies
-- Paste into Supabase SQL Editor to enable multi-device Auth & Cloud Library sync.

create table if not exists public.tracks (
  id text primary key,
  user_id uuid references auth.users(id) on delete cascade not null,
  filename text not null,
  duration double precision default 0,
  bpm double precision,
  musical_key text,
  has_tempo_changes boolean default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.tracks enable row level security;

drop policy if exists "Users can view their own tracks" on public.tracks;
create policy "Users can view their own tracks"
  on public.tracks for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own tracks" on public.tracks;
create policy "Users can insert their own tracks"
  on public.tracks for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own tracks" on public.tracks;
create policy "Users can update their own tracks"
  on public.tracks for update
  using (auth.uid() = user_id);

drop policy if exists "Users can delete their own tracks" on public.tracks;
create policy "Users can delete their own tracks"
  on public.tracks for delete
  using (auth.uid() = user_id);

-- Private storage bucket 'stems' (each user can only access their own <user_id>/ folder)
insert into storage.buckets (id, name, public)
values ('stems', 'stems', false)
on conflict (id) do nothing;

drop policy if exists "Users can upload own stems" on storage.objects;
create policy "Users can upload own stems"
  on storage.objects for insert
  with check (
    bucket_id = 'stems'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

drop policy if exists "Users can read own stems" on storage.objects;
create policy "Users can read own stems"
  on storage.objects for select
  using (
    bucket_id = 'stems'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

drop policy if exists "Users can update own stems" on storage.objects;
create policy "Users can update own stems"
  on storage.objects for update
  using (
    bucket_id = 'stems'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

drop policy if exists "Users can delete own stems" on storage.objects;
create policy "Users can delete own stems"
  on storage.objects for delete
  using (
    bucket_id = 'stems'
    and auth.uid()::text = (storage.foldername(name))[1]
  );
