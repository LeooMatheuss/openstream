/**
 * Quem opera a instância (LGPD, art. 9º): vem do ambiente do servidor do site, em tempo de execução,
 * para cada instância publicar os próprios dados nas políticas.
 */
export function operatorInfo(notInformed: string) {
  const env = (key: string) => process.env[key]?.trim() || notInformed;
  const contact = env('OPERATOR_CONTACT_EMAIL');
  return {
    operator: env('OPERATOR_NAME'),
    document: env('OPERATOR_DOCUMENT'),
    address: env('OPERATOR_ADDRESS'),
    contact,
    dpoName: env('DPO_NAME'),
    dpoEmail: env('DPO_EMAIL'),
    sourceCode: process.env.SOURCE_CODE_URL?.trim() || contact,
  };
}
