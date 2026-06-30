create table if not exists public.hebergements_guyane (
  id text primary key,
  categorie text not null,
  nom text not null,
  restaurant_associe text not null,
  specialite text not null,
  infos_pratiques text not null,
  telephone text not null,
  adresse text not null,
  ville text not null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists hebergements_guyane_ville_idx
  on public.hebergements_guyane (ville);

create index if not exists hebergements_guyane_nom_idx
  on public.hebergements_guyane (nom);

alter table public.hebergements_guyane enable row level security;

revoke all on public.hebergements_guyane from anon, authenticated;
