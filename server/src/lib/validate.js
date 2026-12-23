import { z } from 'zod';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'That ID is not valid.');
export const parentId = objectId.nullable();
export const id = (req, name = 'id') => objectId.parse(req.params[name]);
export { z };
