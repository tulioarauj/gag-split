// Cloud Functions do GagSplit (região São Paulo, junto do Firestore).
import { initializeApp } from 'firebase-admin/app';
import { setGlobalOptions } from 'firebase-functions/v2';

initializeApp();
// maxInstances baixo: limita o custo de um bug ou abuso (plano Blaze não tem teto de gasto)
setGlobalOptions({ region: 'southamerica-east1', maxInstances: 5, memory: '256MiB' });

export { onExpenseWrite } from './expenses.js';
export { addMember, addGhost, leaveGroup, removeMember, createInvite, getInvite, joinGroup } from './groups.js';
