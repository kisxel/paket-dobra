-- Read a shift in one PostgreSQL snapshot and in its original display order.
CREATE FUNCTION read_shift(shift_scope text) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object(
        'version', s.version,
        'draft', jsonb_build_object(
            'name', s.name,
            'warehouse', jsonb_build_object('address', s.warehouse_address, 'point', s.warehouse_point),
            'products', COALESCE((
                SELECT jsonb_agg(jsonb_build_object(
                    'id', p.id, 'name', p.name, 'unit', p.unit, 'stock', p.stock, 'base', p.base,
                    'group', p.product_group, 'expiresOn', p.expires_on, 'lotOf', p.lot_of,
                    'pack', p.pack, 'catalogId', p.catalog_id, 'category', p.category,
                    'source', p.source, 'image', p.image, 'nutrition', p.nutrition
                ) ORDER BY p.position) FROM stock_products p WHERE p.scope = s.scope
            ), '[]'::jsonb),
            'families', COALESCE((
                SELECT jsonb_agg(jsonb_build_object(
                    'id', f.id, 'name', f.name, 'size', f.size,
                    'place', jsonb_build_object('address', f.address, 'point', f.point),
                    'window', f.delivery_window, 'notes', f.notes, 'picks', f.picks, 'excluded', f.excluded, 'needs', f.needs
                ) ORDER BY f.position) FROM families f WHERE f.scope = s.scope
            ), '[]'::jsonb)
        ),
        'packages', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', p.id, 'number', p.number, 'familyId', p.family_id, 'status', p.status,
                'extraId', p.extra_id, 'needs', p.needs,
                'lines', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object('productId', i.product_id, 'quantity', i.quantity) ORDER BY i.position)
                    FROM package_items i WHERE i.scope = s.scope AND i.package_id = p.id
                ), '[]'::jsonb)
            ) ORDER BY p.position) FROM packages p WHERE p.scope = s.scope
        ), '[]'::jsonb),
        'disputes', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', t.id, 'group', t.product_group, 'kind', t.kind, 'resolved', t.resolved,
                'comment', t.comment, 'suggested', t.suggested, 'pending', t.pending,
                'packageIds', COALESCE((
                    SELECT jsonb_agg(p.package_id ORDER BY p.position)
                    FROM ticket_packages p WHERE p.scope = s.scope AND p.ticket_id = t.id
                ), '[]'::jsonb)
            ) ORDER BY t.position) FROM tickets t WHERE t.scope = s.scope
        ), '[]'::jsonb),
        'routes', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'id', h.id, 'key', h.share_key, 'volunteer', h.volunteer, 'createdAt', to_char(h.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'stops', COALESCE((
                    SELECT jsonb_agg(jsonb_build_object('packageId', p.package_id) ORDER BY p.position)
                    FROM handoff_packages p WHERE p.scope = s.scope AND p.handoff_id = h.id
                ), '[]'::jsonb)
            ) ORDER BY h.position) FROM handoffs h WHERE h.scope = s.scope
        ), '[]'::jsonb),
        'history', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'name', h.name, 'families', h.families, 'handedOff', h.handed_off, 'completedAt', to_char(h.completed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
            ) ORDER BY h.position) FROM shift_history h WHERE h.scope = s.scope
        ), '[]'::jsonb),
        'courierSheets', (
            SELECT jsonb_object_agg(c.share_key, jsonb_build_object('volunteer', c.volunteer, 'origin', c.origin, 'stops', c.stops))
            FROM courier_sheets c WHERE c.scope = s.scope
        )
    ) FROM shifts s WHERE s.scope = shift_scope
$$;

-- An active shift is a bounded aggregate. Its state and version change together.
-- Completed shifts and courier snapshots are retained separately.
CREATE FUNCTION write_shift(shift_scope text, document jsonb) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO shifts(scope, version, name, warehouse_address, warehouse_point)
    VALUES (shift_scope, (document->>'version')::integer, document#>>'{draft,name}',
            document#>>'{draft,warehouse,address}', document#>'{draft,warehouse,point}')
    ON CONFLICT (scope) DO UPDATE SET version = EXCLUDED.version, name = EXCLUDED.name,
        warehouse_address = EXCLUDED.warehouse_address, warehouse_point = EXCLUDED.warehouse_point;

    DELETE FROM handoffs WHERE scope = shift_scope;
    DELETE FROM tickets WHERE scope = shift_scope;
    DELETE FROM packages WHERE scope = shift_scope;
    DELETE FROM families WHERE scope = shift_scope;
    DELETE FROM stock_products WHERE scope = shift_scope;

    INSERT INTO stock_products(scope, id, position, name, unit, stock, base, product_group, expires_on,
        lot_of, pack, catalog_id, category, source, image, nutrition)
    SELECT shift_scope, v->>'id', n, v->>'name', v->>'unit', (v->>'stock')::integer, (v->>'base')::integer, v->>'group',
        NULLIF(v->>'expiresOn', '')::date, v->>'lotOf', v->>'pack', NULLIF(v->>'catalogId', ''), v->>'category',
        v->>'source', v->>'image', v->'nutrition'
    FROM jsonb_array_elements(NULLIF(document#>'{draft,products}', 'null')) WITH ORDINALITY AS p(v, n);

    INSERT INTO families(scope, id, position, name, size, address, point, delivery_window, notes, picks, excluded, needs)
    SELECT shift_scope, v->>'id', n, v->>'name', (v->>'size')::integer, v#>>'{place,address}', v#>'{place,point}',
        v->>'window', v->>'notes', COALESCE(NULLIF(v->'picks', 'null'), '[]'), v->'excluded', v->'needs'
    FROM jsonb_array_elements(NULLIF(document#>'{draft,families}', 'null')) WITH ORDINALITY AS f(v, n);

    INSERT INTO packages(scope, id, position, number, family_id, status, extra_id, needs)
    SELECT shift_scope, v->>'id', n, (v->>'number')::integer, v->>'familyId', v->>'status', NULLIF(v->>'extraId', ''), v->'needs'
    FROM jsonb_array_elements(NULLIF(document->'packages', 'null')) WITH ORDINALITY AS p(v, n);

    INSERT INTO package_items(scope, package_id, product_id, position, quantity)
    SELECT shift_scope, p->>'id', v->>'productId', n, (v->>'quantity')::integer
    FROM jsonb_array_elements(NULLIF(document->'packages', 'null')) AS p
    CROSS JOIN LATERAL jsonb_array_elements(NULLIF(p->'lines', 'null')) WITH ORDINALITY AS i(v, n);

    INSERT INTO tickets(scope, id, position, product_group, kind, resolved, comment, suggested, pending)
    SELECT shift_scope, v->>'id', n, v->>'group', v->>'kind', (v->>'resolved')::boolean, v->>'comment',
        COALESCE(NULLIF(v->'suggested', 'null'), '[]'), v->'pending'
    FROM jsonb_array_elements(document->'disputes') WITH ORDINALITY AS t(v, n);

    INSERT INTO ticket_packages(scope, ticket_id, package_id, position)
    SELECT shift_scope, t->>'id', id, n
    FROM jsonb_array_elements(document->'disputes') AS t
    CROSS JOIN LATERAL jsonb_array_elements_text(NULLIF(t->'packageIds', 'null')) WITH ORDINALITY AS p(id, n);

    INSERT INTO handoffs(scope, id, position, share_key, volunteer, created_at)
    SELECT shift_scope, v->>'id', n, v->>'key', v->>'volunteer', (v->>'createdAt')::timestamptz
    FROM jsonb_array_elements(NULLIF(document->'routes', 'null')) WITH ORDINALITY AS h(v, n);

    INSERT INTO handoff_packages(scope, handoff_id, package_id, position)
    SELECT shift_scope, h->>'id', v->>'packageId', n
    FROM jsonb_array_elements(NULLIF(document->'routes', 'null')) AS h
    CROSS JOIN LATERAL jsonb_array_elements(NULLIF(h->'stops', 'null')) WITH ORDINALITY AS p(v, n);

    DELETE FROM shift_history WHERE scope = shift_scope AND position > COALESCE(jsonb_array_length(NULLIF(document->'history', 'null')), 0);
    INSERT INTO shift_history(scope, position, name, families, handed_off, completed_at)
    SELECT shift_scope, n, v->>'name', (v->>'families')::integer, (v->>'handedOff')::integer, (v->>'completedAt')::timestamptz
    FROM jsonb_array_elements(NULLIF(document->'history', 'null')) WITH ORDINALITY AS h(v, n)
    ON CONFLICT (scope, position) DO NOTHING;

    DELETE FROM courier_sheets c WHERE c.scope = shift_scope AND NOT COALESCE((document->'courierSheets') ? c.share_key, false);
    INSERT INTO courier_sheets(scope, share_key, volunteer, origin, stops)
    SELECT shift_scope, key, value->>'volunteer', value->'origin', COALESCE(NULLIF(value->'stops', 'null'), '[]')
    FROM jsonb_each(document->'courierSheets')
    ON CONFLICT (scope, share_key) DO NOTHING;
END
$$;
