/**
 * Calcula los días corridos de atraso entre la fecha de vencimiento (YYYY-MM-DD)
 * y la fecha de referencia/pago, evitando desfases UTC/hora local.
 */
function calcularDiasAtraso(fechaVencimiento, fechaComparacion) {
  const vencStr = String(fechaVencimiento || '').slice(0, 10);
  if (!vencStr) return 0;

  const [anio, mes, dia] = vencStr.split('-').map(Number);
  const comp = (fechaComparacion instanceof Date && !isNaN(fechaComparacion))
    ? fechaComparacion
    : new Date();

  const utcVenc = Date.UTC(anio, mes - 1, dia);
  const utcComp = Date.UTC(comp.getFullYear(), comp.getMonth(), comp.getDate());

  const diffDias = Math.floor((utcComp - utcVenc) / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDias);
}

/**
 * Genera el plan proyectado de cuotas para un contrato.
 * - Cuotas 1 a 12: fijas (sin IPC).
 * - Cuota 13 en adelante: aplican porcentajeIpc sobre monto base.
 */
export function generarPlanCuotas(
  montoTotal,
  cantidadCuotas,
  porcentajeMora = 5.0,
  porcentajeIpc = 0.0,
  fechaReferencia = new Date()
) {
  const cuotas = [];
  const montoPorCuota = Number((Number(montoTotal) / Number(cantidadCuotas)).toFixed(2));

  const fechaSegura = (fechaReferencia instanceof Date && !isNaN(fechaReferencia))
    ? fechaReferencia
    : new Date();

  const anioBase = fechaSegura.getFullYear();
  const mesBase = fechaSegura.getMonth();

  for (let i = 1; i <= cantidadCuotas; i++) {
    const fechaVenc = new Date(anioBase, mesBase + i, 10);
    const anio = fechaVenc.getFullYear();
    const mes = String(fechaVenc.getMonth() + 1).padStart(2, '0');
    const dia = String(fechaVenc.getDate()).padStart(2, '0');
    const periodo = `${anio}-${mes}`;

    const aplicaIpc = i > 12;
    const ajustePorc = aplicaIpc ? Number(porcentajeIpc) : 0;
    const montoIpc = aplicaIpc ? Number(((montoPorCuota * ajustePorc) / 100).toFixed(2)) : 0;
    const totalExigible = Number((montoPorCuota + montoIpc).toFixed(2));

    cuotas.push({
      numero_cuota: i,
      periodo,
      fecha_vencimiento: `${anio}-${mes}-${dia}`,
      monto_base: montoPorCuota,
      aplica_ipc: aplicaIpc,
      ajuste_ipc_porcentaje: ajustePorc,
      monto_ajuste_ipc: montoIpc,
      recargo_mora_porcentaje: Number(porcentajeMora) || 5.0,
      monto_total_exigible: totalExigible,
      estado: 'pendiente'
    });
  }

  return cuotas;
}

/**
 * Liquida el importe exigible de una cuota considerando:
 * - Cuotas 1 a 12: Base fija contractual.
 * - Cuotas 13+: Monto base + Ajuste de IPC publicado para su período.
 * - Mora: proporcional diaria (tasa mensual / 30 * días de atraso), congelada al tope contractual (5% a los 30 días).
 */
export function liquidarCuota(cuota, fechaComparacion = new Date(), ipcPeriodo = 0) {
  const base = Number(cuota.monto_base || 0);

  let ajusteIpc = 0;
  if (cuota.numero_cuota > 12) {
    if (cuota.monto_ajuste_ipc && Number(cuota.monto_ajuste_ipc) > 0) {
      ajusteIpc = Number(cuota.monto_ajuste_ipc);
    } else if (cuota.valor_indice_aplicado && Number(cuota.valor_indice_aplicado) > 0) {
      ajusteIpc = Number(cuota.valor_indice_aplicado);
    } else {
      ajusteIpc = Number(ipcPeriodo || 0);
    }
  }

  const subtotal = Number((base + ajusteIpc).toFixed(2));
  const diasAtraso = calcularDiasAtraso(cuota.fecha_vencimiento, fechaComparacion);
  const enMora = diasAtraso > 0;

  const porcentajeMora = Number(cuota.recargo_mora_porcentaje || 5.0);
  const diasComputables = Math.min(diasAtraso, 30);
  const topeAlcanzado = diasAtraso >= 30;

  // Si alcanzó los 30 días, aplica el 5% exacto; si no, aplica (5% / 30) * días
  const factorMora = topeAlcanzado
    ? porcentajeMora / 100
    : ((porcentajeMora / 100) / 30) * diasComputables;

  const recargoMora = enMora ? Number((subtotal * factorMora).toFixed(2)) : 0;
  const porcentajeMoraEfectivo = enMora
    ? Number(((porcentajeMora / 30) * diasComputables).toFixed(2))
    : 0;

  return {
    montoBase: base,
    montoIpc: ajusteIpc,
    subtotal,
    diasAtraso,
    diasComputables,
    topeAlcanzado,
    porcentajeMora,
    porcentajeMoraEfectivo,
    recargoMora,
    totalExigible: Number((subtotal + recargoMora).toFixed(2)),
    enMora
  };
}