const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizarChavePix(chave: string): string {
  const bruto = chave.trim();

  if (bruto.includes('@') || UUID_PATTERN.test(bruto)) {
    return bruto;
  }

  let digitos = bruto.replace(/\D/g, '');

  if (digitos.startsWith('55') && (digitos.length === 12 || digitos.length === 13)) {
    digitos = digitos.slice(2);
  }

  return `+55${digitos}`;
}

export function isTelefonePixValido(chave: string): boolean {
  return /^\+55\d{10,11}$/.test(chave);
}
