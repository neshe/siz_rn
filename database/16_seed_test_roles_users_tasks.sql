-- =============================================================================
-- Deploy-time target schema selector (SQL*Plus / SQLcl / SQL Developer / DBeaver)
-- Override before running:  DEFINE SIZ_SCHEMA = YOUR_SCHEMA
-- Or run master script:     @database/00_deploy_all.sql
-- =============================================================================
ALTER SESSION SET CURRENT_SCHEMA = &&SIZ_SCHEMA;

-- =============================================================================
-- Migration / Seed Script 16: Extended Test Roles, Org Units, Users & Tasks
--   Ready-to-test personas for Ayarlar -> "Test Kullanıcısı" (when Auth:Enabled = false):
--     - TEST_USER       : ADMIN         @ Genel Merkez          (All records, all tasks, debug tabs ON)
--     - bolge.icanadolu : GENERAL_USER  @ İç Anadolu Bölgesi    (Ankara + Konya + child Müdürlüks)
--     - il.ankara       : NORMAL_USER   @ Ankara İli            (Ankara + Çankaya + Keçiören)
--     - mud.cankaya     : NORMAL_USER   @ Çankaya İşletme Müd.  (Only Çankaya)
--     - saha.gizli      : FIELD_PRIVATE @ Ankara İli            (CAN_VIEW_ALL_IN_SCOPE = 0 -> ONLY own records)
--     - denetci.marmara : AUDITOR       @ Marmara Bölgesi       (Marmara + Audit tasks + debug tabs ON)
--     - mud.kadikoy     : NORMAL_USER   @ Kadıköy İşletme Müd.  (Only Kadıköy)
-- Safe/Idempotent: self-FK tables are merged level-by-level (no ORA-02291).
-- =============================================================================

-- 1. Extended Org Units (level-by-level for FK_SIZ_ORG_PARENT)
MERGE INTO SIZ_ORG_UNIT t USING (
    SELECT 30 AS ID, 1 AS PARENT_ID, 'BOLGE' AS SCOPE_TYPE, 'BOLGE_EGE' AS CODE, 'Ege Bölgesi' AS NAME FROM DUAL
) s ON (t.ID = s.ID)
WHEN NOT MATCHED THEN
    INSERT (ID, PARENT_ID, SCOPE_TYPE, CODE, NAME) VALUES (s.ID, s.PARENT_ID, s.SCOPE_TYPE, s.CODE, s.NAME);

MERGE INTO SIZ_ORG_UNIT t USING (
    SELECT 102 AS ID, 10 AS PARENT_ID, 'IL' AS SCOPE_TYPE, 'IL_KONYA' AS CODE, 'Konya İli' AS NAME FROM DUAL UNION ALL
    SELECT 202,       20,              'IL',               'IL_BURSA',         'Bursa İli'         FROM DUAL UNION ALL
    SELECT 301,       30,              'IL',               'IL_IZMIR',         'İzmir İli'         FROM DUAL
) s ON (t.ID = s.ID)
WHEN NOT MATCHED THEN
    INSERT (ID, PARENT_ID, SCOPE_TYPE, CODE, NAME) VALUES (s.ID, s.PARENT_ID, s.SCOPE_TYPE, s.CODE, s.NAME);

MERGE INTO SIZ_ORG_UNIT t USING (
    SELECT 1012 AS ID, 101 AS PARENT_ID, 'MUDURLUK' AS SCOPE_TYPE, 'MUD_ANKARA_KECIOREN' AS CODE, 'Keçiören İşletme Müd.' AS NAME FROM DUAL UNION ALL
    SELECT 1021,       102,              'MUDURLUK',               'MUD_KONYA_SELCUKLU',          'Selçuklu İşletme Müd.'         FROM DUAL UNION ALL
    SELECT 2012,       201,              'MUDURLUK',               'MUD_IST_BESIKTAS',            'Beşiktaş İşletme Müd.'         FROM DUAL UNION ALL
    SELECT 2021,       202,              'MUDURLUK',               'MUD_BURSA_NILUFER',           'Nilüfer İşletme Müd.'          FROM DUAL UNION ALL
    SELECT 3011,       301,              'MUDURLUK',               'MUD_IZMIR_KONAK',             'Konak İşletme Müd.'            FROM DUAL
) s ON (t.ID = s.ID)
WHEN NOT MATCHED THEN
    INSERT (ID, PARENT_ID, SCOPE_TYPE, CODE, NAME) VALUES (s.ID, s.PARENT_ID, s.SCOPE_TYPE, s.CODE, s.NAME);

-- 2. Additional Roles (FIELD_PRIVATE & AUDITOR)
MERGE INTO SIZ_ROLE t USING (
    SELECT 4 AS ID, 'FIELD_PRIVATE' AS CODE, 'Kısıtlı Saha Personeli' AS NAME,
           'Yalnızca kendi oluşturduğu kayıtları haritada görebilir (CAN_VIEW_ALL_IN_SCOPE = 0).' AS DESCRIPTION,
           0 AS CAN_VIEW_ALL_IN_SCOPE, 0 AS CAN_DELETE_ANY_IN_SCOPE, 0 AS SHOW_DEBUG_TABS FROM DUAL UNION ALL
    SELECT 5,       'AUDITOR',               'Bölge Denetçisi',
           'Kapsamı içindeki tüm kayıtları ve denetim görevlerini görüntüler, debug sekmeleri açıktır.',
           1, 0, 1 FROM DUAL
) s ON (t.ID = s.ID)
WHEN NOT MATCHED THEN
    INSERT (ID, CODE, NAME, DESCRIPTION, CAN_VIEW_ALL_IN_SCOPE, CAN_DELETE_ANY_IN_SCOPE, SHOW_DEBUG_TABS)
    VALUES (s.ID, s.CODE, s.NAME, s.DESCRIPTION, s.CAN_VIEW_ALL_IN_SCOPE, s.CAN_DELETE_ANY_IN_SCOPE, s.SHOW_DEBUG_TABS);

-- 3. Test & Corporate Sicil Users mapped to Roles & Location Scopes
MERGE INTO SIZ_USER_ROLE_SCOPE t USING (
    SELECT '184575'          AS USERNAME, 1 AS ROLE_ID, 1    AS ORG_UNIT_ID FROM DUAL UNION ALL -- Kurumsal Admin (Genel Merkez)
    SELECT '184844',                      2,            1                   FROM DUAL UNION ALL -- Kurumsal Genel Kullanıcı (Genel Merkez)
    SELECT '062850',                      3,            101                 FROM DUAL UNION ALL -- Kurumsal Saha Kullanıcısı (Ankara İli)
    SELECT 'bolge.icanadolu',             2,            10                  FROM DUAL UNION ALL
    SELECT 'il.ankara',                   3,            101                 FROM DUAL UNION ALL
    SELECT 'mud.cankaya',                 3,            1011                FROM DUAL UNION ALL
    SELECT 'saha.gizli',                  4,            101                 FROM DUAL UNION ALL
    SELECT 'denetci.marmara',             5,            20                  FROM DUAL UNION ALL
    SELECT 'mud.kadikoy',                 3,            2011                FROM DUAL
) s ON (UPPER(t.USERNAME) = UPPER(s.USERNAME) AND t.ROLE_ID = s.ROLE_ID AND t.ORG_UNIT_ID = s.ORG_UNIT_ID)
WHEN NOT MATCHED THEN
    INSERT (USERNAME, ROLE_ID, ORG_UNIT_ID) VALUES (s.USERNAME, s.ROLE_ID, s.ORG_UNIT_ID);

-- Optional per-user debug tab overrides in SIZ_USER_CONFIG
MERGE INTO SIZ_USER_CONFIG t USING (
    SELECT '184575'          AS USERNAME, 1 AS SHOW_DEBUG_TABS, 'Kurumsal Admin (184575) — tüm yetkiler ve debug açık' AS NOTES FROM DUAL UNION ALL
    SELECT 'denetci.marmara',             1,                    'Marmara denetçisi GNSS/Ağ test açık'                           FROM DUAL UNION ALL
    SELECT 'il.ankara',                   0,                    'Normal saha kullanıcısı debug kapalı'                          FROM DUAL
) s ON (UPPER(t.USERNAME) = UPPER(s.USERNAME))
WHEN NOT MATCHED THEN
    INSERT (USERNAME, SHOW_DEBUG_TABS, NOTES) VALUES (s.USERNAME, s.SHOW_DEBUG_TABS, s.NOTES);

-- 4. Additional Task Types ('Periyodik Denetim', 'Planlı Bakım')
MERGE INTO SIZ_TASK_TYPE t USING (
    SELECT 3 AS ID, 'DENETIM' AS CODE, 'Periyodik Denetim' AS NAME, '#8B5CF6' AS COLOR_HEX, 30 AS SORT_ORDER FROM DUAL UNION ALL
    SELECT 4,       'BAKIM',           'Planlı Bakım',              '#F59E0B',              40               FROM DUAL
) s ON (t.ID = s.ID)
WHEN NOT MATCHED THEN
    INSERT (ID, CODE, NAME, COLOR_HEX, SORT_ORDER) VALUES (s.ID, s.CODE, s.NAME, s.COLOR_HEX, s.SORT_ORDER);

-- 5. Additional Example Tasks (1004: Cable Audit, 1005: Pole Maintenance, 1006: Citizen Info with 0 min photos)
MERGE INTO SIZ_TASK_DEFINITION t USING (
    SELECT 1004 AS ID, 3 AS TASK_TYPE_ID, 'TASK_CABLE_AUDIT'     AS CODE, 'Kablo Hattı Güvenlik Denetimi' AS NAME,
           'Kablo ağacı, uzunluk ölçümü, güvenlik riski ve koşullu acil önlem kutusu.' AS DESCRIPTION,
           2 AS MIN_PHOTO_COUNT, 0 AS SHOW_AMOUNT_COST, 40 AS SORT_ORDER FROM DUAL UNION ALL
    SELECT 1005,       4,                 'TASK_POLE_MAINT',              'Direk Boyama / Bakım Formu',
           'Bakım türü, süre (dk), enerji kesintisi onayı ve maliyet takibi.',
           1,                    1,                     50               FROM DUAL UNION ALL
    SELECT 1006,       2,                 'TASK_CITIZEN_REPORT',          'Vatandaş / Saha Bildirimi',
           'Fotoğraf zorunlu olmayan (Min 0 Foto) hızlı bildirim formu.',
           0,                    0,                     60               FROM DUAL
) s ON (t.ID = s.ID)
WHEN NOT MATCHED THEN
    INSERT (ID, TASK_TYPE_ID, CODE, NAME, DESCRIPTION, MIN_PHOTO_COUNT, SHOW_AMOUNT_COST, SORT_ORDER)
    VALUES (s.ID, s.TASK_TYPE_ID, s.CODE, s.NAME, s.DESCRIPTION, s.MIN_PHOTO_COUNT, s.SHOW_AMOUNT_COST, s.SORT_ORDER);

-- 6. Dynamic Fields for Tasks 1004, 1005, 1006 (root fields first, then conditional children)
MERGE INTO SIZ_TASK_FIELD t USING (
    -- Task 1004: Cable Audit (Cascading rooted at 400=Cable + Number + Radio + Date)
    SELECT 10041 AS ID, 1004 AS TASK_ID, 'CABLE_TREE'     AS CODE, 'Kablo Arıza Katmanı'      AS LABEL, 'CASCADING_DROPDOWN' AS FIELD_TYPE, 10 AS SORT_ORDER, 1 AS IS_REQUIRED, NULL AS PLACEHOLDER,             NULL AS DEFAULT_VALUE, NULL AS UNIT_LABEL, 400  AS DROPDOWN_ROOT_ID, NULL AS OPTIONS_JSON,                                      NULL AS PARENT_FIELD_ID, NULL AS VISIBLE_WHEN_VALUE FROM DUAL UNION ALL
    SELECT 10042,       1004,            'SPAN_LENGTH',            'Hasarlı Hat Uzunluğu',              'NUMBER',                           20,               1,                'Örn: 25',                       NULL,                  'm',                NULL,                     NULL,                                                      NULL,                    NULL                       FROM DUAL UNION ALL
    SELECT 10043,       1004,            'SAFETY_RISK',            'Güvenlik Riski',                    'RADIO',                            30,               1,                NULL,                            'Hayır',               NULL,               NULL,                     '["Hayır","Orta Risk","Yüksek Risk"]',                     NULL,                    NULL                       FROM DUAL UNION ALL
    SELECT 10044,       1004,            'TARGET_DATE',            'Planlanan Müdahale Tarihi',         'DATE',                             50,               0,                'YYYY-AA-GG',                    NULL,                  NULL,               NULL,                     NULL,                                                      NULL,                    NULL                       FROM DUAL UNION ALL
    -- Task 1005: Pole Maintenance
    SELECT 10051,       1005,            'POLE_NO',                'Direk Numarası',                    'TEXT',                             10,               1,                'Örn: DRK-06-884',               NULL,                  NULL,               NULL,                     NULL,                                                      NULL,                    NULL                       FROM DUAL UNION ALL
    SELECT 10052,       1005,            'MAINT_TYPE',             'Bakım Türü',                        'DROPDOWN',                         20,               1,                NULL,                            NULL,                  NULL,               NULL,                     '["Boyama","İzolatör Değişimi","Topraklama","Diğer"]',     NULL,                    NULL                       FROM DUAL UNION ALL
    SELECT 10054,       1005,            'DURATION_MIN',           'Harcanan Süre',                     'NUMBER',                           30,               0,                '30',                            NULL,                  'dk',               NULL,                     NULL,                                                      NULL,                    NULL                       FROM DUAL UNION ALL
    SELECT 10055,       1005,            'POWER_CUT',              'Enerji Kesintisi Yapıldı mı?',      'CHECKBOX',                         40,               0,                NULL,                            'false',               NULL,               NULL,                     NULL,                                                      NULL,                    NULL                       FROM DUAL UNION ALL
    -- Task 1006: Citizen Report (0 min photo)
    SELECT 10061,       1006,            'REPORTER_INFO',          'Bildiren Ad / Telefon',             'TEXT',                             10,               1,                'Ad Soyad / 05xx...',            NULL,                  NULL,               NULL,                     NULL,                                                      NULL,                    NULL                       FROM DUAL UNION ALL
    SELECT 10062,       1006,            'REPORT_TOPIC',           'Bildirim Konusu',                   'RADIO',                            20,               1,                NULL,                            'Hasar',               NULL,               NULL,                     '["Kesinti","Hasar","Yeni Talep"]',                        NULL,                    NULL                       FROM DUAL UNION ALL
    SELECT 10063,       1006,            'REPORT_DETAIL',          'Detaylı Açıklama',                  'TEXTAREA',                         30,               1,                'Vatandaş talebini yazın...',    NULL,                  NULL,               NULL,                     NULL,                                                      NULL,                    NULL                       FROM DUAL
) s ON (t.ID = s.ID)
WHEN NOT MATCHED THEN
    INSERT (ID, TASK_ID, CODE, LABEL, FIELD_TYPE, SORT_ORDER, IS_REQUIRED, PLACEHOLDER, DEFAULT_VALUE, UNIT_LABEL, DROPDOWN_ROOT_ID, OPTIONS_JSON, PARENT_FIELD_ID, VISIBLE_WHEN_VALUE)
    VALUES (s.ID, s.TASK_ID, s.CODE, s.LABEL, s.FIELD_TYPE, s.SORT_ORDER, s.IS_REQUIRED, s.PLACEHOLDER, s.DEFAULT_VALUE, s.UNIT_LABEL, s.DROPDOWN_ROOT_ID, s.OPTIONS_JSON, s.PARENT_FIELD_ID, s.VISIBLE_WHEN_VALUE);

-- Conditional child fields for Tasks 1004 & 1005
MERGE INTO SIZ_TASK_FIELD t USING (
    SELECT 10045 AS ID, 1004 AS TASK_ID, 'SHEATH_DETAIL' AS CODE, 'Kılıf Hasar Detayı'   AS LABEL, 'TEXT'     AS FIELD_TYPE, 15 AS SORT_ORDER, 1 AS IS_REQUIRED, 'Yırtık boyutunu yazın...'         AS PLACEHOLDER, NULL AS DEFAULT_VALUE, NULL AS UNIT_LABEL, NULL AS DROPDOWN_ROOT_ID, NULL AS OPTIONS_JSON, 10041 AS PARENT_FIELD_ID, 'CABLE_OH_JACKET' AS VISIBLE_WHEN_VALUE FROM DUAL UNION ALL
    SELECT 10046,       1004,            'RISK_ACTION',           'Alınan Acil Önlem',             'TEXTAREA',               35,               1,                'Şerit çekildi, ekip yönlendirildi...',            NULL,                  NULL,               NULL,                     NULL,                 10043,                    'Yüksek Risk'                           FROM DUAL UNION ALL
    SELECT 10053,       1005,            'MAINT_OTHER',           'Diğer Bakım Açıklaması',        'TEXT',                   25,               1,                'Yapılan işlemi açıklayın...',                     NULL,                  NULL,               NULL,                     NULL,                 10052,                    'Diğer'                                 FROM DUAL
) s ON (t.ID = s.ID)
WHEN NOT MATCHED THEN
    INSERT (ID, TASK_ID, CODE, LABEL, FIELD_TYPE, SORT_ORDER, IS_REQUIRED, PLACEHOLDER, DEFAULT_VALUE, UNIT_LABEL, DROPDOWN_ROOT_ID, OPTIONS_JSON, PARENT_FIELD_ID, VISIBLE_WHEN_VALUE)
    VALUES (s.ID, s.TASK_ID, s.CODE, s.LABEL, s.FIELD_TYPE, s.SORT_ORDER, s.IS_REQUIRED, s.PLACEHOLDER, s.DEFAULT_VALUE, s.UNIT_LABEL, s.DROPDOWN_ROOT_ID, s.OPTIONS_JSON, s.PARENT_FIELD_ID, s.VISIBLE_WHEN_VALUE);

-- 7. Role-to-Task Assignments (controls which tasks each role sees & can create)
MERGE INTO SIZ_TASK_ROLE_ACCESS t USING (
    -- ADMIN (1): All tasks (1001..1006)
    SELECT 1004 AS TASK_ID, 1 AS ROLE_ID FROM DUAL UNION ALL
    SELECT 1005,            1            FROM DUAL UNION ALL
    SELECT 1006,            1            FROM DUAL UNION ALL
    -- GENERAL_USER (2): All tasks (1001..1006)
    SELECT 1004,            2            FROM DUAL UNION ALL
    SELECT 1005,            2            FROM DUAL UNION ALL
    SELECT 1006,            2            FROM DUAL UNION ALL
    -- NORMAL_USER (3): 1001, 1003, 1005, 1006 (no Audit tasks 1002/1004)
    SELECT 1005,            3            FROM DUAL UNION ALL
    SELECT 1006,            3            FROM DUAL UNION ALL
    -- FIELD_PRIVATE (4): 1001, 1003, 1005, 1006 (only own records visible on map)
    SELECT 1001,            4            FROM DUAL UNION ALL
    SELECT 1003,            4            FROM DUAL UNION ALL
    SELECT 1005,            4            FROM DUAL UNION ALL
    SELECT 1006,            4            FROM DUAL UNION ALL
    -- AUDITOR (5): Audit & Info tasks (1002, 1003, 1004, 1006)
    SELECT 1002,            5            FROM DUAL UNION ALL
    SELECT 1003,            5            FROM DUAL UNION ALL
    SELECT 1004,            5            FROM DUAL UNION ALL
    SELECT 1006,            5            FROM DUAL
) s ON (t.TASK_ID = s.TASK_ID AND t.ROLE_ID = s.ROLE_ID AND t.ORG_UNIT_ID IS NULL)
WHEN NOT MATCHED THEN
    INSERT (TASK_ID, ROLE_ID, ORG_UNIT_ID, CAN_CREATE, CAN_VIEW)
    VALUES (s.TASK_ID, s.ROLE_ID, NULL, 1, 1);

COMMIT;
