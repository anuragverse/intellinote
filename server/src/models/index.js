import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const { ObjectId } = Schema.Types;

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    color: { type: String, required: true },
  },
  { timestamps: true },
);

const workspaceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    members: [
      {
        _id: false,
        user: { type: ObjectId, ref: 'User', required: true },
        role: { type: String, enum: ['owner', 'admin', 'editor', 'viewer'], required: true },
        joinedAt: { type: Date, default: Date.now },
      },
    ],
    treeVersion: { type: Number, default: 0 },
  },
  { timestamps: true },
);
workspaceSchema.index({ 'members.user': 1 });

// archivedAt says whether an item is archived. archiveRoot says which archive action did it,
// so restoring a folder brings back exactly what that action hid and nothing else.
const archivable = {
  archivedAt: { type: Date, default: null },
  archiveRoot: { type: ObjectId, default: null },
};

const folderSchema = new Schema(
  {
    workspace: { type: ObjectId, ref: 'Workspace', required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    parent: { type: ObjectId, ref: 'Folder', default: null },
    createdBy: { type: ObjectId, ref: 'User', required: true },
    ...archivable,
  },
  { timestamps: true },
);
folderSchema.index({ workspace: 1, archivedAt: 1, parent: 1 });
folderSchema.index({ archiveRoot: 1 });

const documentSchema = new Schema(
  {
    workspace: { type: ObjectId, ref: 'Workspace', required: true },
    folder: { type: ObjectId, ref: 'Folder', default: null },
    title: { type: String, trim: true, maxlength: 200, default: '' },
    state: { type: Buffer, select: false },
    text: { type: String, default: '', select: false },
    imageRefs: { type: [ObjectId], default: [], select: false },
    shares: [
      {
        _id: false,
        user: { type: ObjectId, ref: 'User', required: true },
        role: { type: String, enum: ['editor', 'viewer'], required: true },
      },
    ],
    createdBy: { type: ObjectId, ref: 'User', required: true },
    editedBy: { type: ObjectId, ref: 'User' },
    editedAt: { type: Date, default: Date.now },
    ...archivable,
  },
  { timestamps: true },
);
documentSchema.index({ workspace: 1, archivedAt: 1, folder: 1 });
documentSchema.index({ archiveRoot: 1 });
documentSchema.index({ 'shares.user': 1 });
documentSchema.index({ imageRefs: 1 });

const imageSchema = new Schema(
  {
    workspace: { type: ObjectId, ref: 'Workspace', required: true, index: true },
    document: { type: ObjectId, ref: 'Document', required: true, index: true },
    uploadedBy: { type: ObjectId, ref: 'User', required: true },
    publicId: { type: String, required: true },
    url: { type: String, required: true },
    width: Number,
    height: Number,
    bytes: Number,
    format: String,
  },
  { timestamps: true },
);

const versionSchema = new Schema(
  {
    document: { type: ObjectId, ref: 'Document', required: true },
    state: { type: Buffer, required: true, select: false },
    kind: { type: String, enum: ['auto', 'named', 'before-restore'], default: 'auto' },
    name: { type: String, trim: true, maxlength: 80, default: '' },
    editors: [{ type: ObjectId, ref: 'User' }],
    imageRefs: { type: [ObjectId], default: [], select: false },
    words: { type: Number, default: 0 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
versionSchema.index({ document: 1, createdAt: -1 });
versionSchema.index({ imageRefs: 1 });

export const User = model('User', userSchema);
export const Workspace = model('Workspace', workspaceSchema);
export const Folder = model('Folder', folderSchema);
export const Document = model('Document', documentSchema);
export const Image = model('Image', imageSchema);
export const Version = model('Version', versionSchema);
