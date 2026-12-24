import {
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from './firebase';
import { generateId } from './crypto';
import type {
  AgentTaskRecord,
  AgentTaskStep,
  AiMemoryRecord,
  DocCommentRecord,
  WorkspaceRecord,
} from './types';

function requireUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('You must be signed in to perform this action.');
  return uid;
}

// ==================================================================
// Page 09: AI Memory
// ==================================================================
export async function createAiMemory(params: {
  fact: string;
  topic: string;
  sourceFileId?: string;
  sourceFilename?: string;
  confidence?: 'high' | 'medium' | 'low';
}): Promise<AiMemoryRecord> {
  const uid = requireUid();
  const id = generateId('mem');
  const path = `users/${uid}/aiMemory/${id}`;
  try {
    const rec: AiMemoryRecord = {
      id,
      ownerId: uid,
      fact: params.fact.trim().slice(0, 1200),
      topic: (params.topic.trim() || 'General').slice(0, 64),
      sourceFileId: (params.sourceFileId || '').slice(0, 128),
      sourceFilename: (params.sourceFilename || '').slice(0, 240),
      status: 'active',
      confidence: params.confidence || 'medium',
    };
    await setDoc(doc(db, 'users', uid, 'aiMemory', id), {
      ...rec,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return rec;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAiMemory(
  id: string,
  updates: { fact?: string; topic?: string; status?: 'active' | 'outdated' },
): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/aiMemory/${id}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (typeof updates.fact === 'string') payload.fact = updates.fact.trim().slice(0, 1200);
    if (typeof updates.topic === 'string') payload.topic = (updates.topic.trim() || 'General').slice(0, 64);
    if (updates.status === 'active' || updates.status === 'outdated') payload.status = updates.status;
    await updateDoc(doc(db, 'users', uid, 'aiMemory', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAiMemory(id: string): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/aiMemory/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'aiMemory', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ==================================================================
// Page 10: AI Agent Tasks
// ==================================================================
export async function createAgentTask(params: {
  goal: string;
  planSummary: string;
  steps: AgentTaskStep[];
}): Promise<AgentTaskRecord> {
  const uid = requireUid();
  const id = generateId('agt');
  const path = `users/${uid}/agentTasks/${id}`;
  try {
    const rec: AgentTaskRecord = {
      id,
      ownerId: uid,
      goal: params.goal.trim().slice(0, 800),
      planSummary: params.planSummary.trim().slice(0, 1200),
      status: 'awaiting_approval',
      steps: params.steps.slice(0, 10),
      resultReport: '',
    };
    await setDoc(doc(db, 'users', uid, 'agentTasks', id), {
      ...rec,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return rec;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAgentTask(
  id: string,
  updates: {
    status: AgentTaskRecord['status'];
    steps: AgentTaskStep[];
    resultReport?: string;
  },
): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/agentTasks/${id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'agentTasks', id), {
      status: updates.status,
      steps: updates.steps.slice(0, 10),
      resultReport: (updates.resultReport || '').slice(0, 4000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAgentTask(id: string): Promise<void> {
  const uid = requireUid();
  try {
    await deleteDoc(doc(db, 'users', uid, 'agentTasks', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/agentTasks/${id}`);
  }
}

// ==================================================================
// Page 26: Collaboration Workspaces & Document Comments
// ==================================================================
export async function createWorkspace(params: {
  name: string;
  description: string;
  memberEmails: string[];
  fileIds: string[];
}): Promise<WorkspaceRecord> {
  const uid = requireUid();
  const id = generateId('ws');
  const path = `users/${uid}/workspaces/${id}`;
  try {
    const cleanEmails = Array.from(
      new Set(params.memberEmails.map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@'))),
    ).slice(0, 20);
    const rec: WorkspaceRecord = {
      id,
      ownerId: uid,
      name: params.name.trim().slice(0, 120),
      description: params.description.trim().slice(0, 400),
      memberEmails: cleanEmails,
      fileIds: Array.from(new Set(params.fileIds)).slice(0, 50),
      roleLabel: 'Owner',
    };
    await setDoc(doc(db, 'users', uid, 'workspaces', id), {
      ...rec,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return rec;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateWorkspace(
  id: string,
  updates: { name?: string; description?: string; memberEmails?: string[]; fileIds?: string[] },
): Promise<void> {
  const uid = requireUid();
  const path = `users/${uid}/workspaces/${id}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (typeof updates.name === 'string') payload.name = updates.name.trim().slice(0, 120);
    if (typeof updates.description === 'string') payload.description = updates.description.trim().slice(0, 400);
    if (Array.isArray(updates.memberEmails)) {
      payload.memberEmails = Array.from(
        new Set(updates.memberEmails.map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@'))),
      ).slice(0, 20);
    }
    if (Array.isArray(updates.fileIds)) {
      payload.fileIds = Array.from(new Set(updates.fileIds)).slice(0, 50);
    }
    await updateDoc(doc(db, 'users', uid, 'workspaces', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWorkspace(id: string): Promise<void> {
  const uid = requireUid();
  try {
    await deleteDoc(doc(db, 'users', uid, 'workspaces', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/workspaces/${id}`);
  }
}

export async function addDocComment(params: {
  workspaceId: string;
  fileId: string;
  filename: string;
  content: string;
}): Promise<DocCommentRecord> {
  const uid = requireUid();
  const email = (auth.currentUser?.email || 'owner@cloudvault.local').slice(0, 254);
  const id = generateId('cmt');
  const path = `users/${uid}/docComments/${id}`;
  try {
    const rec: DocCommentRecord = {
      id,
      ownerId: uid,
      workspaceId: params.workspaceId.slice(0, 128),
      fileId: params.fileId.slice(0, 128),
      filename: params.filename.slice(0, 240),
      authorEmail: email,
      content: params.content.trim().slice(0, 2000),
    };
    await setDoc(doc(db, 'users', uid, 'docComments', id), {
      ...rec,
      createdAt: serverTimestamp(),
    });
    return rec;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteDocComment(id: string): Promise<void> {
  const uid = requireUid();
  try {
    await deleteDoc(doc(db, 'users', uid, 'docComments', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/docComments/${id}`);
  }
}
