// Opções globais. Fica num módulo próprio, importado primeiro no index: em ES modules os imports rodam antes
// do corpo do arquivo, então chamar setGlobalOptions no index chegaria tarde para as funções já declaradas.
import { initializeApp } from 'firebase-admin/app';
import { setGlobalOptions } from 'firebase-functions/v2';

initializeApp();
// maxInstances baixo: limita o custo de um bug ou abuso (plano Blaze não tem teto de gasto)
setGlobalOptions({ region: 'southamerica-east1', maxInstances: 5, memory: '256MiB' });
