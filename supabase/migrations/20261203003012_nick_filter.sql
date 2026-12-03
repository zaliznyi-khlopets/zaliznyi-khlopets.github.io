-- Фильтр ников: нормализация (латиница<->кириллица, leet, повторы, разделители) + списки основ.
-- ROLLBACK (вручную):
--   drop function if exists private.clean_nick(text), private.nick_is_bad(text), private.nick_norm(text, text, boolean);
--   drop table if exists private.bad_stems;

-- view: 'cyr' = всё приводим к кириллице, 'lat' = всё приводим к латинице.
-- spaced=false: слитно (ловит "х.у.й", "х у й"); spaced=true: токены через пробел (для точных слов).
create function private.nick_norm(t text, v text, spaced boolean)
returns text language plpgsql immutable set search_path = '' as $$
declare x text := lower(coalesce(t, ''));
begin
  x := regexp_replace(x, '[ъь''’ʼ`]', '', 'g');
  if v = 'cyr' then
    -- латинские двойники и leet -> кириллица
    x := translate(x, 'abcehkmoptxyi0134@$!6', 'абсенкмортхуиоиечасиб');
    -- укр/рус варианты букв -> одна форма
    x := translate(x, 'іїыйєэёґ', 'ииииееег');
    x := regexp_replace(x, case when spaced then '[^а-я ]' else '[^а-я]' end, case when spaced then ' ' else '' end, 'g');
  else
    -- кириллица-двойники и leet -> латиница
    x := translate(x, 'авекмнорстухі0134@$!57', 'abekmhopctyxioieaasist');
    x := translate(x, 'cyjq', 'kiik');
    x := regexp_replace(x, case when spaced then '[^a-z ]' else '[^a-z]' end, case when spaced then ' ' else '' end, 'g');
  end if;
  x := regexp_replace(x, '(.)\1+', '\1', 'g');
  return btrim(x);
end $$;

create table private.bad_stems (
  view text not null check (view in ('cyr', 'lat')),
  kind text not null check (kind in ('sub', 'word')),
  stem text not null check (stem <> ''),
  primary key (view, kind, stem)
);
alter table private.bad_stems enable row level security;

-- sub  = основа внутри ника (в т.ч. слитно); word = только целым словом (чтобы не ловить "Сукачов", "Херсон").
insert into private.bad_stems (view, kind, stem)
select v, k, private.nick_norm(s, v, false) from (values
  ('cyr','sub','хуй'),('cyr','sub','хуя'),('cyr','sub','хує'),('cyr','sub','хуї'),('cyr','sub','хуё'),
  ('cyr','sub','пізд'),('cyr','sub','пизд'),('cyr','sub','пезд'),
  ('cyr','sub','бляд'),('cyr','sub','блят'),('cyr','sub','бляц'),
  ('cyr','sub','їбат'),('cyr','sub','єбат'),('cyr','sub','ебат'),('cyr','sub','ебан'),('cyr','sub','ебал'),
  ('cyr','sub','ебуч'),('cyr','sub','еблан'),('cyr','sub','заеб'),('cyr','sub','наеб'),('cyr','sub','проеб'),
  ('cyr','sub','выеб'),('cyr','sub','уебан'),
  ('cyr','sub','пердол'),('cyr','sub','пердун'),('cyr','sub','пердеж'),
  ('cyr','sub','сучк'),('cyr','sub','сучар'),
  ('cyr','sub','мудак'),('cyr','sub','мудил'),('cyr','sub','мудозв'),
  ('cyr','sub','залуп'),('cyr','sub','гандон'),('cyr','sub','гондон'),
  ('cyr','sub','шлюх'),('cyr','sub','курв'),
  ('cyr','sub','підар'),('cyr','sub','пидор'),('cyr','sub','пидар'),('cyr','sub','педик'),('cyr','sub','підор'),
  ('cyr','sub','педераст'),('cyr','sub','гомик'),
  ('cyr','sub','херн'),('cyr','sub','нахер'),('cyr','sub','похер'),
  ('cyr','sub','срак'),('cyr','sub','гівн'),('cyr','sub','говн'),('cyr','sub','гавн'),('cyr','sub','дерьм'),
  ('cyr','sub','жоп'),('cyr','sub','шмар'),('cyr','sub','шалав'),
  ('cyr','sub','трахн'),('cyr','sub','трахат'),('cyr','sub','дроч'),
  ('cyr','sub','дебил'),('cyr','sub','идиот'),
  ('cyr','sub','нигер'),('cyr','sub','ниггер'),('cyr','sub','хохол'),('cyr','sub','кацап'),
  ('cyr','sub','гитлер'),('cyr','sub','гітлер'),
  ('cyr','word','сука'),('cyr','word','суки'),('cyr','word','сук'),('cyr','word','хер'),('cyr','word','чмо'),
  ('cyr','word','мразь'),('cyr','word','мраз'),('cyr','word','даун'),('cyr','word','жид'),
  ('cyr','word','еб'),('cyr','word','бля'),('cyr','word','пидр'),
  ('lat','sub','fuck'),('lat','sub','fuk'),('lat','sub','shit'),('lat','sub','bitch'),('lat','sub','biatch'),
  ('lat','sub','cunt'),('lat','sub','pussy'),('lat','sub','whore'),('lat','sub','slut'),
  ('lat','sub','nigger'),('lat','sub','nigga'),('lat','sub','faggot'),('lat','sub','asshole'),
  ('lat','sub','wanker'),('lat','sub','bastard'),('lat','sub','retard'),('lat','sub','rapist'),
  ('lat','sub','hitler'),('lat','sub','porn'),('lat','sub','motherf'),('lat','sub','cocksuck'),
  ('lat','sub','dickhead'),('lat','sub','blowjob'),
  ('lat','sub','pizd'),('lat','sub','blyad'),('lat','sub','blyat'),('lat','sub','ebat'),('lat','sub','ebal'),
  ('lat','sub','eban'),('lat','sub','nahui'),('lat','sub','pohui'),('lat','sub','huilo'),('lat','sub','huylo'),
  ('lat','sub','mudak'),('lat','sub','mudil'),('lat','sub','gandon'),('lat','sub','gondon'),('lat','sub','zalup'),
  ('lat','sub','shlyuh'),('lat','sub','shlyukh'),('lat','sub','kurva'),('lat','sub','govno'),('lat','sub','gavno'),
  ('lat','sub','hohol'),('lat','sub','kacap'),('lat','sub','katsap'),('lat','sub','pidor'),('lat','sub','pidar'),
  ('lat','word','hui'),('lat','word','huy'),('lat','word','xui'),('lat','word','xuy'),('lat','word','huj'),
  ('lat','word','fag'),('lat','word','suka'),('lat','word','jopa'),('lat','word','zhopa'),('lat','word','gnida'),
  ('lat','word','nazi'),('lat','word','pidr')
) t(v, k, s)
on conflict do nothing;

create function private.nick_is_bad(p text)
returns boolean language plpgsql stable set search_path = '' as $$
declare v text; j text; s text;
begin
  foreach v in array array['cyr', 'lat'] loop
    j := private.nick_norm(p, v, false);
    s := ' ' || regexp_replace(private.nick_norm(p, v, true), '\s+', ' ', 'g') || ' ';
    if exists (
      select 1 from private.bad_stems b
      where b.view = v
        and ((b.kind = 'sub' and position(b.stem in j) > 0)
          or (b.kind = 'word' and position(' ' || b.stem || ' ' in s) > 0))
    ) then
      return true;
    end if;
  end loop;
  return false;
end $$;

-- Возвращает {"nick": "..."} или {"error": "nick_empty|nick_too_long|nick_chars|nick_rejected"}
create function private.clean_nick(p text)
returns jsonb language plpgsql stable set search_path = '' as $$
declare n text := btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'));
begin
  if n = '' then return jsonb_build_object('error', 'nick_empty'); end if;
  if char_length(n) > 20 then return jsonb_build_object('error', 'nick_too_long'); end if;
  if n ~ '[\x01-\x1f\x7f<>&"\\​-‏‪-‮⁠﻿]' then
    return jsonb_build_object('error', 'nick_chars');
  end if;
  if lower(n) ~ '(https?:|www\.|t\.me|\.com|\.ua|\.ru|\.net|\.org)' or private.nick_is_bad(n) then
    return jsonb_build_object('error', 'nick_rejected');
  end if;
  return jsonb_build_object('nick', n);
end $$;

revoke execute on all functions in schema private from public;
