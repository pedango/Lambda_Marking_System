import type { RequestHandler } from './$types';
import { json, error } from '@sveltejs/kit';
import { db, type ServerAnnotation } from '$lib/server/models';

export const GET: RequestHandler = async ({ url }) => {
	const pdfFileId = url.searchParams.get('pdfFileId');
	if (!pdfFileId) {
		throw error(400, 'pdfFileId required');
	}

	const list = Array.from(db.annotations.values()).filter((a) => a.pdfFileId === pdfFileId);
	return json(list);
};

export const POST: RequestHandler = async ({ request }) => {
	const body = await request.json();
	if (!body.pdfFileId || !body.pageNumber || !body.kind) {
		throw error(400, 'pdfFileId, pageNumber and kind are required');
	}

	const id = crypto.randomUUID();
	const now = new Date().toISOString();

	const ann: ServerAnnotation = {
		id,
		pdfFileId: body.pdfFileId,
		pageNumber: body.pageNumber,
		kind: body.kind,
		payload: body.payload ?? {},
		createdBy: body.userId ?? 'anonymous',
		createdAt: now
	};

	db.annotations.set(id, ann);
	return json(ann, { status: 201 });
};
