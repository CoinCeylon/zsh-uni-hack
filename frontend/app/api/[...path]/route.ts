import { handleMockRequest } from '../../../mock/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const GET = handleMockRequest;
export const POST = handleMockRequest;
export const PATCH = handleMockRequest;
