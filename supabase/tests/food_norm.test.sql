begin;

-- private.food_norm (20261213300000_regional_food_db.sql) must give exactly what the TypeScript foodNorm gives
-- (packages/shared/src/food/food-norm.ts). The fixture below is the ONE shared list: this file runs it through SQL and
-- packages/shared/test/food/food-norm-sql-twin.test.ts reads it from this file and runs it through TypeScript.
-- Pairs are [input, expected]. Keep the $fixture$ markers: the TypeScript test finds the list by them.
create temp table fx on commit drop as
select t.x ->> 0 as input, t.x ->> 1 as expected, t.ord
from jsonb_array_elements($fixture$[
  ["feijão", "feijao"],
  ["Feijão Carioca", "feijao carioca"],
  ["Pão de Queijo", "pao de queijo"],
  ["pao de queijo", "pao de queijo"],
  ["açaí", "acai"],
  ["AÇAÍ", "acai"],
  ["café com leite", "cafe com leite"],
  ["pé-de-moleque", "pe de moleque"],
  ["maçã", "maca"],
  ["Coração de frango", "coracao de frango"],
  ["Crème Brûlée", "creme brulee"],
  ["Ñandú", "nandu"],
  ["köfte", "kofte"],
  ["Yoğurt", "yogurt"],
  ["YOĞURT", "yogurt"],
  ["yogurt", "yogurt"],
  ["IŞIK İçli Köfte", "isik icli kofte"],
  ["ısırgan", "isirgan"],
  ["İSKENDER", "iskender"],
  ["İstanbul", "istanbul"],
  ["Ilık su", "ilik su"],
  ["ÇİĞ KÖFTE", "cig kofte"],
  ["şeker çorbası", "seker corbasi"],
  ["Mercimek Çorbası", "mercimek corbasi"],
  ["Tavuk Şiş", "tavuk sis"],
  ["Süt", "sut"],
  ["é decomposed", "e decomposed"],
  ["Straße", "strasse"],
  ["Aloo", "alu"],
  ["aaloo", "alu"],
  ["alo", "alu"],
  ["Aaloo gobhi", "alu gobi"],
  ["aloo-gobhi (dry)", "alu gobi dry"],
  ["dal", "dal"],
  ["Daal", "dal"],
  ["dhal", "dal"],
  ["DAHL", "dal"],
  ["dhaal makhani", "dal makhani"],
  ["Panir", "paneer"],
  ["paner tikka", "paneer tikka"],
  ["paneer", "paneer"],
  ["gobhee", "gobi"],
  ["chhole bhature", "chole bhature"],
  ["chhola", "chole"],
  ["choley", "chole"],
  ["rajmah chawal", "rajma chawal"],
  ["sabji", "sabzi"],
  ["subzi", "sabzi"],
  ["sabzee", "sabzi"],
  ["parantha", "paratha"],
  ["chapati", "roti"],
  ["chapatti", "roti"],
  ["phulka", "roti"],
  ["Biriyani", "biryani"],
  ["briyani", "biryani"],
  ["khichri", "khichdi"],
  ["kichdi", "khichdi"],
  ["kichri", "khichdi"],
  ["idly", "idli"],
  ["dosai", "dosa"],
  ["dahi", "dahi"],
  ["chai", "chai"],
  ["chaay", "chai"],
  ["dale", "dale"],
  ["dalia", "dalia"],
  ["alooo", "alooo"],
  ["daals", "daals"],
  ["  dal   tadka ", "dal tadka"],
  ["dal-tadka", "dal tadka"],
  ["dal_tadka", "dal tadka"],
  ["dal/chawal", "dal chawal"],
  ["dal\ttadka\n", "dal tadka"],
  ["dal tadka", "dal tadka"],
  ["dal　tadka", "dal tadka"],
  ["Mrs. Smith's (2%)", "mrs smith s 2%"],
  ["a,b;c:d", "a b c d"],
  ["constructor", "constructor"],
  ["toString", "tostring"],
  ["__proto__", "proto"],
  ["आलू  गोभी", "आलू गोभी"],
  ["दाल", "दाल"],
  ["दाल तड़का", "दाल तड़का"],
  ["दाल तड़का", "दाल तड़का"],
  ["", ""],
  ["   ", ""],
  ["-", ""]
]$fixture$::jsonb) with ordinality as t(x, ord);

select plan((select count(*)::int from fx) + 4);

select is(private.food_norm(input), expected, format('food_norm(%s)', to_jsonb(input)::text)) from fx order by ord;
select is(private.food_norm(null), '', 'null gives an empty string');
select ok((select provolatile = 'i' from pg_proc where oid = 'private.food_norm(text)'::regprocedure), 'food_norm is immutable');
select ok((select proconfig @> array['search_path=""'] from pg_proc where oid = 'private.food_norm(text)'::regprocedure),
  'food_norm has an empty search_path');
select ok(not has_function_privilege('anon', 'private.food_norm(text)', 'execute')
  and not has_function_privilege('authenticated', 'private.food_norm(text)', 'execute'), 'nobody calls food_norm directly');

select * from finish();
rollback;
