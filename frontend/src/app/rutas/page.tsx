"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { rolActual } from "@/lib/rol";
import { AlertTriangle, History, Loader2, Route, Truck, Upload } from "lucide-react";
import { useManifiesto } from "@/contexts/ManifiestoContext";
import {
  asignarRepartidor,
  actualizarCabeceraProvincial,
  actualizarPuntoPartida,
  asignarRepartidorATodos,
  asignarSalidaRuta,
  buscarPuntoPartida,
  copiarAsignacionesAnteriores,
  buscarUbicacionParada,
  corregirUbicacionParada,
  crearPuntoPartida,
  crearRepartidor,
  crearUsuario,
  descargarRutaRepartidorExcel,
  editarRepartidor,
  eliminarPuntoPartida,
  eliminarRepartidor,
  obtenerPuntosPartida,
  obtenerRepartidores,
  obtenerResumenRutas,
  obtenerRutaRepartidor,
  obtenerUsuarios,
  prepararCoordenadas,
  quitarCorreccionParada,
  type ParadaRuta,
  type ProgresoGeocodificacion,
  type PuntoPartida,
  type ResultadoLugar,
  type ResumenRutas,
  type RutaRepartidor,
} from "@/lib/api";
import { PanelEquipo } from "./components/panel-equipo";
import { PanelRuta } from "./components/panel-ruta";
import { DialogoAcceso, type NuevoAcceso } from "./components/dialogo-acceso";
import {
  DialogoRepartidor,
  type RepartidorEditado,
} from "./components/dialogo-repartidor";
import { DialogoBase, type NuevaBase } from "./components/dialogo-base";
import {
  DialogoConfirmacion,
  type Confirmacion,
} from "./components/dialogo-confirmacion";
import {
  DialogoCorreccion,
  type Correccion,
} from "./components/dialogo-correccion";
import {
  CLAVE_PROVINCIA,
  CLAVE_REPARTIDOR,
  copiarAlPortapapeles,
  normalizarTexto,
  ordenarProvincias,
  rutaComoTexto,
} from "./components/utils";

export default function RutasPage() {
  const { metadata, manifiestoId } = useManifiesto();

  const [isAdmin, setIsAdmin] = useState(false);
  const [provincia, setProvincia] = useState("");
  const [resumen, setResumen] = useState<ResumenRutas | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [repartidores, setRepartidores] = useState<string[]>([]);
  const [puntos, setPuntos] = useState<PuntoPartida[]>([]);
  const [nuevoRepartidor, setNuevoRepartidor] = useState("");
  const [repartidorEditado, setRepartidorEditado] = useState<RepartidorEditado | null>(null);
  const [guardandoRepartidor, setGuardandoRepartidor] = useState(false);
  const [asignandoTodos, setAsignandoTodos] = useState(false);
  const [copiandoAsignaciones, setCopiandoAsignaciones] = useState(false);
  const [repartidorSel, setRepartidorSel] = useState("");

  // Elige el repartidor y lo recuerda para la próxima visita a Rutas.
  const elegirRepartidor = (nombre: string) => {
    setRepartidorSel(nombre);
    if (nombre) window.localStorage.setItem(CLAVE_REPARTIDOR, nombre);
  };
  // Cuentas ya vinculadas a cada repartidor: {repartidor: username}.
  const [accesos, setAccesos] = useState<Record<string, string>>({});
  const [acceso, setAcceso] = useState<NuevoAcceso | null>(null);
  const [creandoAcceso, setCreandoAcceso] = useState(false);
  const [ruta, setRuta] = useState<RutaRepartidor | null>(null);
  const [cargandoRuta, setCargandoRuta] = useState(false);
  const [soloPendientes, setSoloPendientes] = useState(true);
  const [geocodificando, setGeocodificando] = useState(false);
  const [progreso, setProgreso] = useState<ProgresoGeocodificacion | null>(null);
  const [exportandoRuta, setExportandoRuta] = useState(false);
  const [correccion, setCorreccion] = useState<Correccion | null>(null);
  const [guardandoCorreccion, setGuardandoCorreccion] = useState(false);
  const [buscandoCoordenadas, setBuscandoCoordenadas] = useState(false);
  const [nuevaBase, setNuevaBase] = useState<NuevaBase | null>(null);
  const [guardandoBase, setGuardandoBase] = useState(false);
  const [buscandoBase, setBuscandoBase] = useState(false);
  // Resultados de la búsqueda de la base y avisos, dentro del modal: un toast
  // queda detrás del <dialog> y no se ve.
  const [resultadosBase, setResultadosBase] = useState<ResultadoLugar[]>([]);
  const [respaldoBase, setRespaldoBase] = useState(false);
  const [resultadoSel, setResultadoSel] = useState<number | null>(null);
  const [errorBase, setErrorBase] = useState<string | null>(null);
  // Confirmación pendiente, siempre con el mismo modal del resto de la app.
  const [confirmacion, setConfirmacion] = useState<Confirmacion | null>(null);
  // Sube cada vez que cambia algo que afecta a la ruta (asignaciones,
  // coordenadas nuevas) para volver a pedirla aunque el repartidor sea el mismo.
  const [versionRuta, setVersionRuta] = useState(0);
  // Búsqueda dentro de la ruta ya calculada. Solo oculta paradas en pantalla:
  // el orden, los kilómetros y el Excel siguen siendo los de la ruta completa.
  const [busquedaRuta, setBusquedaRuta] = useState("");
  // Error del mapa al preparar coordenadas: se enseña en una caja con botón
  // de reintentar, en vez de solo en un aviso que se va.
  const [errorCoordenadas, setErrorCoordenadas] = useState<string | null>(null);
  // El último error de la base vino del mapa: se puede repetir la búsqueda.
  const [errorConReintento, setErrorConReintento] = useState(false);

  useEffect(() => {
    setIsAdmin(rolActual() === "admin");
  }, []);

  const provincias = useMemo(
    () => ordenarProvincias(metadata?.resumen.map((r) => r.provincia) ?? []),
    [metadata]
  );

  // La provincia elegida se guarda: al salir de Rutas y volver, sigue puesta la
  // última. Si esa provincia ya no está en el manifiesto, se usa la primera.
  useEffect(() => {
    if (provincias.length === 0) return;
    if (provincia && provincias.includes(provincia)) return;

    const guardada = window.localStorage.getItem(CLAVE_PROVINCIA);
    if (guardada && !provincias.includes(guardada)) {
      // La provincia guardada ya no está en el manifiesto: se olvida.
      window.localStorage.removeItem(CLAVE_PROVINCIA);
    } else if (guardada) {
      setProvincia(guardada);
      return;
    }
    setProvincia(provincias[0]);
  }, [provincias, provincia]);

  const cargarResumen = useCallback(async () => {
    if (!manifiestoId || !provincia) return;
    setCargando(true);
    setError(null);
    try {
      const [datos, nombres, bases] = await Promise.all([
        obtenerResumenRutas(manifiestoId, provincia),
        obtenerRepartidores(),
        obtenerPuntosPartida(),
      ]);
      setResumen(datos);
      setRepartidores(nombres);
      setPuntos(bases);
      // Si el repartidor guardado ya no existe (se borró o cambió el
      // manifiesto), se olvida: no se deja un nombre viejo en el navegador.
      const guardado = window.localStorage.getItem(CLAVE_REPARTIDOR) ?? "";
      if (guardado && !nombres.includes(guardado)) {
        window.localStorage.removeItem(CLAVE_REPARTIDOR);
      }
      setRepartidorSel((actual) => {
        // Primero el que ya estaba, luego el último guardado y si no, el primero
        // con municipios en esta provincia.
        for (const candidato of [actual, guardado]) {
          if (
            candidato &&
            datos.repartidores.some((r) => r.nombre === candidato && r.municipios.length > 0)
          ) {
            return candidato;
          }
        }
        return datos.repartidores.find((r) => r.municipios.length > 0)?.nombre ?? "";
      });
    } catch (err: any) {
      setResumen(null);
      setError(
        err?.response?.data?.detail || "No se pudo cargar la provincia en este manifiesto"
      );
    } finally {
      setCargando(false);
    }
  }, [manifiestoId, provincia]);

  const cargarRuta = useCallback(async () => {
    if (!manifiestoId || !provincia || !repartidorSel) {
      setRuta(null);
      return;
    }
    setCargandoRuta(true);
    try {
      setRuta(
        await obtenerRutaRepartidor(manifiestoId, repartidorSel, provincia, soloPendientes)
      );
    } catch {
      setRuta(null);
      toast.error("No se pudo calcular la ruta");
    } finally {
      setCargandoRuta(false);
    }
  }, [manifiestoId, provincia, repartidorSel, soloPendientes, versionRuta]);

  // Qué repartidores ya tienen cuenta. Solo el admin puede leer los usuarios.
  const cargarAccesos = useCallback(async () => {
    if (rolActual() !== "admin") return;
    try {
      const usuarios = await obtenerUsuarios();
      const mapa: Record<string, string> = {};
      for (const usuario of usuarios as {
        username: string;
        role: string;
        repartidor?: string | null;
      }[]) {
        if (usuario.role === "repartidor" && usuario.repartidor) {
          mapa[usuario.repartidor] = usuario.username;
        }
      }
      setAccesos(mapa);
    } catch {
      // Sin esta lista la pantalla de rutas sigue funcionando igual.
    }
  }, []);

  useEffect(() => {
    cargarAccesos();
  }, [cargarAccesos]);

  useEffect(() => {
    cargarResumen();
  }, [cargarResumen]);

  useEffect(() => {
    cargarRuta();
  }, [cargarRuta]);

  // Al cambiar de repartidor o de provincia la búsqueda deja de tener sentido.
  useEffect(() => {
    setBusquedaRuta("");
  }, [repartidorSel, provincia]);

  const paradasFiltradas = useMemo(() => {
    const termino = normalizarTexto(busquedaRuta);
    if (!termino) return ruta?.paradas ?? [];
    return (ruta?.paradas ?? []).filter((parada) =>
      normalizarTexto(
        [
          parada.municipio,
          parada.direccion,
          parada.remitente,
          parada.destinatario,
          parada.telefono,
          parada.estado,
          ...parada.hbls,
        ].join(" ")
      ).includes(termino)
    );
  }, [ruta, busquedaRuta]);

  const agregarRepartidor = async (evento: React.FormEvent) => {
    evento.preventDefault();
    const nombre = nuevoRepartidor.trim();
    if (!nombre) return;
    try {
      setRepartidores(await crearRepartidor(nombre));
      setNuevoRepartidor("");
      toast.success(`${nombre} añadido`);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "No se pudo añadir el repartidor");
    }
  };

  const borrarRepartidor = (nombre: string) => {
    setConfirmacion({
      titulo: "Confirmar eliminación",
      mensaje: (
        <>
          ¿Eliminar a <b>{nombre}</b>? Sus municipios quedarán sin asignar.
        </>
      ),
      accion: "Eliminar",
      peligro: true,
      alConfirmar: () => void eliminarRepartidorConfirmado(nombre),
    });
  };

  const eliminarRepartidorConfirmado = async (nombre: string) => {
    try {
      setRepartidores(await eliminarRepartidor(nombre));
      if (repartidorSel === nombre) {
        setRepartidorSel("");
        window.localStorage.removeItem(CLAVE_REPARTIDOR);
      }
      toast.success(`${nombre} eliminado`);
      await cargarResumen();
      setVersionRuta((v) => v + 1);
    } catch {
      toast.error("No se pudo eliminar el repartidor");
    }
  };

  const abrirEditarRepartidor = (nombre: string) => {
    setRepartidorEditado({ original: nombre, nombre });
  };

  const guardarRepartidor = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (!repartidorEditado) return;
    const original = repartidorEditado.original;
    const nuevo = repartidorEditado.nombre.trim();
    if (!nuevo) {
      toast.error("El nombre no puede estar vacío");
      return;
    }
    if (nuevo === original) {
      setRepartidorEditado(null);
      return;
    }
    setGuardandoRepartidor(true);
    try {
      setRepartidores(await editarRepartidor(original, nuevo));
      if (repartidorSel === original) {
        setRepartidorSel(nuevo);
        window.localStorage.setItem(CLAVE_REPARTIDOR, nuevo);
      }
      setRepartidorEditado(null);
      toast.success(`Repartidor renombrado a ${nuevo}`);
      await cargarResumen();
      await cargarAccesos();
      setVersionRuta((v) => v + 1);
    } catch (err: any) {
      toast.error(
        err?.response?.data?.detail || "No se pudo editar el repartidor"
      );
    } finally {
      setGuardandoRepartidor(false);
    }
  };

  const cambiarAsignacion = async (municipio: string, valor: string) => {
    if (!manifiestoId) return;
    try {
      await asignarRepartidor(manifiestoId, provincia, municipio, valor || null);
      await cargarResumen();
      setVersionRuta((v) => v + 1);
    } catch {
      toast.error("No se pudo guardar la asignación");
    }
  };

  // Asigna de una vez todos los municipios de la provincia al mismo repartidor.
  const asignarTodosAMunicipios = async (nombre: string) => {
    if (!manifiestoId) return;
    setAsignandoTodos(true);
    try {
      const { municipios } = await asignarRepartidorATodos(
        manifiestoId,
        provincia,
        nombre
      );
      toast.success(
        `${municipios.length} municipio(s) asignados a ${nombre}`
      );
      await cargarResumen();
      setVersionRuta((v) => v + 1);
    } catch {
      toast.error("No se pudieron asignar los municipios");
    } finally {
      setAsignandoTodos(false);
    }
  };

  // Reaplica para todo el manifiesto la copia de asignaciones del anterior,
  // sin tocar los municipios que ya tienen repartidor.
  const copiarAsignacionesDelAnterior = async () => {
    if (!manifiestoId) return;
    setCopiandoAsignaciones(true);
    try {
      const { asignaciones_copiadas, municipios_sin_asignar } =
        await copiarAsignacionesAnteriores(manifiestoId);
      const pendientes = municipios_sin_asignar.length;
      if (asignaciones_copiadas > 0) {
        toast.success(
          `${asignaciones_copiadas} municipio(s) asignados como en el manifiesto anterior` +
            (pendientes > 0 ? `. Quedan ${pendientes} sin asignar.` : ".")
        );
      } else if (pendientes > 0) {
        toast.error(
          `No hay asignaciones anteriores para ${pendientes} municipio(s)`
        );
      } else {
        toast.success("Todos los municipios ya tenían repartidor");
      }
      await cargarResumen();
      setVersionRuta((v) => v + 1);
    } catch (err: any) {
      toast.error(
        err?.response?.data?.detail ||
          "No se pudieron copiar las asignaciones del manifiesto anterior"
      );
    } finally {
      setCopiandoAsignaciones(false);
    }
  };

  // Sugiere un usuario a partir del nombre: «José Pérez» → «joseperez».
  const abrirAcceso = (nombre: string) => {
    setAcceso({
      repartidor: nombre,
      username: normalizarTexto(nombre).replace(/[^a-z0-9]+/g, ""),
      password: "",
    });
  };

  const crearAcceso = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (!acceso) return;
    setCreandoAcceso(true);
    try {
      await crearUsuario({
        username: acceso.username.trim(),
        password: acceso.password,
        role: "repartidor",
        repartidor: acceso.repartidor,
      });
      toast.success(`Acceso creado para ${acceso.repartidor}`);
      setAcceso(null);
      await cargarAccesos();
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "No se pudo crear el acceso");
    } finally {
      setCreandoAcceso(false);
    }
  };

  const elegirRepartidorParaTodos = (nombre: string) => {
    if (!manifiestoId || !nombre || !resumen || resumen.municipios.length === 0) {
      return;
    }
    const ajenos = resumen.municipios.filter(
      (municipio) => municipio.repartidor && municipio.repartidor !== nombre
    ).length;
    if (ajenos === 0) {
      void asignarTodosAMunicipios(nombre);
      return;
    }
    setConfirmacion({
      titulo: "Confirmar asignación de municipios",
      mensaje: (
        <>
          Se asignarán <b>{resumen.municipios.length}</b> municipios a{" "}
          <b>{nombre}</b>. {ajenos === 1
            ? "1 ya tiene otro repartidor y cambiará de dueño."
            : `${ajenos} ya tienen otro repartidor y cambiarán de dueño.`}{" "}
          ¿Continuar?
        </>
      ),
      accion: "Asignar todos",
      alConfirmar: () => void asignarTodosAMunicipios(nombre),
    });
  };

  const prepararCoordenadasDeProvincia = async () => {
    if (!manifiestoId) return;
    setGeocodificando(true);
    setProgreso(null);
    setErrorCoordenadas(null);
    let consultadas = 0;
    let anterior = Number.POSITIVE_INFINITY;
    try {
      for (let vuelta = 0; vuelta < 80; vuelta++) {
        const avance = await prepararCoordenadas(manifiestoId, provincia, 20);
        setProgreso(avance);
        consultadas += avance.procesadas;

        // Si no quedan pendientes, o el lote no avanza (direcciones que el
        // mapa no encuentra), se corta en vez de repetir en bucle.
        if (avance.pendientes === 0) break;
        if (avance.pendientes >= anterior) break;
        anterior = avance.pendientes;
      }
      toast.success(
        consultadas > 0
          ? `Coordenadas preparadas (${consultadas} direcciones consultadas)`
          : "No había direcciones pendientes"
      );
      await cargarResumen();
      setVersionRuta((v) => v + 1);
    } catch (err: any) {
      const mensaje =
        err?.response?.data?.detail || "No se pudieron preparar las coordenadas";
      setErrorCoordenadas(mensaje);
      toast.error(mensaje);
    } finally {
      setGeocodificando(false);
    }
  };

  const exportarRuta = async () => {
    if (!manifiestoId || !repartidorSel) return;
    setExportandoRuta(true);
    try {
      await descargarRutaRepartidorExcel(manifiestoId, repartidorSel, provincia);
    } catch {
      toast.error("No se pudo exportar la ruta");
    } finally {
      setExportandoRuta(false);
    }
  };

  const copiarRuta = async () => {
    if (!ruta || ruta.paradas.length === 0) return;
    const copiado = await copiarAlPortapapeles(rutaComoTexto(ruta, provincia));
    if (copiado) {
      toast.success("Ruta copiada: pégala en WhatsApp");
    } else {
      toast.error("El navegador no dejó copiar la ruta. Prueba desde el Excel.");
    }
  };

  const cambiarSalida = async (valor: string) => {
    if (!manifiestoId || !repartidorSel) return;
    try {
      await asignarSalidaRuta(
        manifiestoId,
        provincia,
        repartidorSel,
        valor ? Number(valor) : null
      );
      setVersionRuta((v) => v + 1);
    } catch {
      toast.error("No se pudo cambiar el punto de salida");
    }
  };

  const buscarBase = async () => {
    if (!nuevaBase) return;
    if (!nuevaBase.direccion.trim()) {
      setErrorBase("Escribe la dirección de la base");
      return;
    }
    setBuscandoBase(true);
    setErrorBase(null);
    setErrorConReintento(false);
    setResultadosBase([]);
    setRespaldoBase(false);
    setResultadoSel(null);
    try {
      const { resultados, respaldo, mensaje } = await buscarPuntoPartida(
        nuevaBase.direccion,
        "",
        provincia
      );
      setResultadosBase(resultados);
      setRespaldoBase(respaldo);
      if (resultados.length === 0) {
        setErrorBase(
          mensaje ||
            "El mapa no encontró esa dirección. Puedes escribir las coordenadas a mano."
        );
      }
    } catch (err: any) {
      setErrorBase(
        err?.response?.data?.detail ||
          "No se pudo consultar el mapa. Comprueba la conexión y vuelve a intentarlo."
      );
      setErrorConReintento(true);
    } finally {
      setBuscandoBase(false);
    }
  };

  // El operador elige el lugar correcto de la lista; hasta que elija, las
  // coordenadas no se tocan.
  const elegirResultado = (lugar: ResultadoLugar, indice: number) => {
    setResultadoSel(indice);
    setErrorBase(null);
    setErrorConReintento(false);
    setNuevaBase((actual) =>
      actual
        ? { ...actual, lat: lugar.lat.toFixed(6), lon: lugar.lon.toFixed(6) }
        : actual
    );
  };

  // Crea la base y la deja como salida del repartidor, o guarda los cambios
  // de la base que se está editando.
  const crearBase = async (nombre: string, lat: number, lon: number) => {
    if (!nuevaBase || !manifiestoId || !repartidorSel) return;
    setGuardandoBase(true);
    try {
      if (nuevaBase.cabecera) {
        await actualizarCabeceraProvincial(provincia, lat, lon);
        setNuevaBase(null);
        setResultadosBase([]);
        setRespaldoBase(false);
        setResultadoSel(null);
        setErrorBase(null);
        setConfirmacion(null);
        setVersionRuta((v) => v + 1);
        toast.success(`Cabecera provincial de ${provincia} actualizada`);
        return;
      }
      if (nuevaBase.id != null) {
        const { puntos: actualizados } = await actualizarPuntoPartida(
          nuevaBase.id,
          { nombre, direccion: nuevaBase.direccion.trim(), lat, lon }
        );
        setPuntos(actualizados);
        setNuevaBase(null);
        setResultadosBase([]);
        setRespaldoBase(false);
        setResultadoSel(null);
        setErrorBase(null);
        setConfirmacion(null);
        setVersionRuta((v) => v + 1);
        toast.success(`Base actualizada: ${nombre}`);
        return;
      }
      const { puntos: actualizados, id } = await crearPuntoPartida({
        nombre,
        direccion: nuevaBase.direccion.trim(),
        lat,
        lon,
      });
      setPuntos(actualizados);
      await asignarSalidaRuta(manifiestoId, provincia, repartidorSel, id);
      setNuevaBase(null);
      setResultadosBase([]);
      setRespaldoBase(false);
      setResultadoSel(null);
      setErrorBase(null);
      setConfirmacion(null);
      setVersionRuta((v) => v + 1);
      toast.success(`${repartidorSel} sale de ${nombre}`);
    } catch (err: any) {
      setErrorBase(err?.response?.data?.detail || "No se pudo guardar la base");
    } finally {
      setGuardandoBase(false);
    }
  };

  const guardarBase = async () => {
    if (!nuevaBase || !manifiestoId || !repartidorSel) return;
    const nombre = nuevaBase.nombre.trim();
    const lat = Number(nuevaBase.lat.replace(",", "."));
    const lon = Number(nuevaBase.lon.replace(",", "."));
    if (!nuevaBase.cabecera && !nombre) {
      setErrorBase("Ponle un nombre a la base");
      return;
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      setErrorBase("Escribe la latitud y la longitud de la base");
      return;
    }
    // Si el lugar elegido está en otra provincia, se confirma con el mismo
    // modal que usa el resto de la app antes de crear la base.
    const fueraDeProvincia =
      resultadoSel !== null ? resultadosBase[resultadoSel] : null;
    if (fueraDeProvincia?.misma_provincia === false) {
      const provinciaLugar = fueraDeProvincia.provincia || "otra provincia";
      const loQueSeGuarda = nuevaBase.cabecera ? "la cabecera" : "la base";
      setConfirmacion({
        titulo: nuevaBase.cabecera
          ? "Confirmar cabecera en otra provincia"
          : "Confirmar base en otra provincia",
        mensaje: (
          <>
            El lugar elegido está en <b>{provinciaLugar}</b>, no en{" "}
            <b>{provincia}</b>. Si guardas {loQueSeGuarda} ahí, la ruta saldrá
            de otra provincia. ¿Guardar de todas formas?
          </>
        ),
        accion: "Guardar de todas formas",
        alConfirmar: () => void crearBase(nombre, lat, lon),
        alCancelar: () =>
          setErrorBase(
            `No se guardó ${loQueSeGuarda}: el lugar está en ${provinciaLugar}, no en ${provincia}. Elige otro resultado.`
          ),
      });
      return;
    }
    await crearBase(nombre, lat, lon);
  };

  // Abre el mismo formulario de alta con los datos de la base cargados.
  const editarBase = (puntoId: number) => {
    const base = puntos.find((punto) => punto.id === puntoId);
    if (!base) return;
    setNuevaBase({
      id: base.id,
      nombre: base.nombre,
      direccion: base.direccion,
      lat: String(base.lat),
      lon: String(base.lon),
    });
    setResultadosBase([]);
    setRespaldoBase(false);
    setResultadoSel(null);
    setErrorBase(null);
    setErrorConReintento(false);
    setConfirmacion(null);
  };

  // Edita las coordenadas de la cabecera provincial, que es la salida por
  // defecto cuando el repartidor no tiene una base asignada.
  const editarCabecera = () => {
    setNuevaBase({
      cabecera: true,
      nombre: "",
      direccion: "",
      lat: ruta?.origen?.lat != null ? String(ruta.origen.lat) : "",
      lon: ruta?.origen?.lon != null ? String(ruta.origen.lon) : "",
    });
    setResultadosBase([]);
    setRespaldoBase(false);
    setResultadoSel(null);
    setErrorBase(null);
    setErrorConReintento(false);
    setConfirmacion(null);
  };

  const borrarBase = (puntoId: number) => {
    const base = puntos.find((punto) => punto.id === puntoId);
    if (!base) return;
    setConfirmacion({
      titulo: "Confirmar eliminación de la base",
      mensaje: (
        <>
          ¿Eliminar la base <b>{base.nombre}</b>? Los repartidores que salían de
          ella pasarán a la cabecera provincial.
        </>
      ),
      accion: "Eliminar",
      peligro: true,
      alConfirmar: () => void eliminarBaseConfirmada(puntoId),
    });
  };

  const eliminarBaseConfirmada = async (puntoId: number) => {
    try {
      setPuntos(await eliminarPuntoPartida(puntoId));
      setVersionRuta((v) => v + 1);
      toast.success("Base eliminada");
    } catch {
      toast.error("No se pudo eliminar la base");
    }
  };

  const abrirCorreccion = (parada: ParadaRuta) => {
    setCorreccion({
      parada,
      direccion: parada.direccion,
      lat: parada.lat != null ? String(parada.lat) : "",
      lon: parada.lon != null ? String(parada.lon) : "",
      corregida: parada.precision === "manual",
    });
  };

  const buscarEnMapa = async () => {
    if (!correccion) return;
    setBuscandoCoordenadas(true);
    try {
      const { lat, lon } = await buscarUbicacionParada(
        correccion.direccion,
        correccion.parada.municipio,
        provincia
      );
      if (lat == null || lon == null) {
        toast.error(
          "El mapa no encontró esa dirección. Puedes escribir las coordenadas a mano."
        );
        return;
      }
      setCorreccion((actual) =>
        actual ? { ...actual, lat: String(lat), lon: String(lon) } : actual
      );
      toast.success("Coordenadas encontradas");
    } catch {
      toast.error("No se pudo consultar el mapa");
    } finally {
      setBuscandoCoordenadas(false);
    }
  };

  const guardarCorreccion = async () => {
    if (!correccion) return;
    const lat = Number(correccion.lat.replace(",", "."));
    const lon = Number(correccion.lon.replace(",", "."));
    if (
      !correccion.lat.trim() ||
      !correccion.lon.trim() ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon)
    ) {
      toast.error("Escribe la latitud y la longitud de la parada");
      return;
    }

    setGuardandoCorreccion(true);
    try {
      await corregirUbicacionParada({
        provincia,
        municipio: correccion.parada.municipio,
        direccion: correccion.parada.direccion_original,
        direccion_corregida: correccion.direccion.trim() || undefined,
        lat,
        lon,
      });
      toast.success("Ubicación corregida");
      setCorreccion(null);
      await cargarResumen();
      setVersionRuta((v) => v + 1);
    } catch (err: any) {
      toast.error(
        err?.response?.data?.detail || "No se pudo guardar la corrección"
      );
    } finally {
      setGuardandoCorreccion(false);
    }
  };

  const descartarCorreccion = async () => {
    if (!correccion) return;
    setGuardandoCorreccion(true);
    try {
      await quitarCorreccionParada(
        provincia,
        correccion.parada.municipio,
        correccion.parada.direccion_original
      );
      toast.success("Corrección eliminada");
      setCorreccion(null);
      await cargarResumen();
      setVersionRuta((v) => v + 1);
    } catch {
      toast.error("No se pudo quitar la corrección");
    } finally {
      setGuardandoCorreccion(false);
    }
  };


  if (!metadata || !manifiestoId) {
    return (
      <main className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 p-8">
        <div className="w-full">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-12 text-center">
            <Truck className="mx-auto h-12 w-12 text-slate-300" />
            <h1 className="mt-4 text-xl font-bold text-slate-900">
              Aún no hay manifiesto
            </h1>
            <p className="mt-2 text-slate-600">
              Elige o sube un manifiesto para preparar las rutas de reparto.
            </p>
            <Link
              href="/manifiestos"
              className="mt-6 inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 font-medium text-white transition-colors hover:bg-primary/90"
            >
              <Upload className="h-4 w-4" /> Ir a Manifiestos
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const paradasSinUbicar = ruta?.sin_ubicar ?? 0;

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100 py-8 px-4">
      <div className="w-full space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-3 text-3xl font-bold text-slate-900">
              <Route className="h-7 w-7 text-primary" />
              Rutas de reparto
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              El orden de visita más corto para cada repartidor en la provincia
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {isAdmin && (
              <button
                type="button"
                onClick={copiarAsignacionesDelAnterior}
                disabled={copiandoAsignaciones}
                className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
                title="Asigna a cada municipio sin repartidor el que tenía en el manifiesto anterior"
              >
                {copiandoAsignaciones ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <History className="h-4 w-4" />
                )}
                Copiar del anterior
              </button>
            )}
            <label className="text-sm font-medium text-slate-700" htmlFor="provincia-ruta">
              Provincia
            </label>
            <select
              id="provincia-ruta"
              value={provincia}
              onChange={(evento) => {
                setProvincia(evento.target.value);
                window.localStorage.setItem(CLAVE_PROVINCIA, evento.target.value);
                setRepartidorSel("");
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-primary focus:outline-none"
            >
              {provincias.map((nombre) => (
                <option key={nombre} value={nombre}>
                  {nombre}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={soloPendientes}
                onChange={(evento) => setSoloPendientes(evento.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Ocultar entregadas
            </label>
          </div>
        </div>

        {cargando && !resumen && (
          <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-12 text-slate-600">
            <Loader2 className="h-5 w-5 animate-spin" /> Calculando paradas...
          </div>
        )}

        {error && (
          <div className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <AlertTriangle className="h-5 w-5 flex-shrink-0" />
            {error}
          </div>
        )}

        {resumen && (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
            <PanelEquipo
              resumen={resumen}
              repartidores={repartidores}
              repartidorSel={repartidorSel}
              accesos={accesos}
              isAdmin={isAdmin}
              nuevoRepartidor={nuevoRepartidor}
              asignandoTodos={asignandoTodos}
              onNuevoRepartidor={setNuevoRepartidor}
              onAgregar={agregarRepartidor}
              onElegir={elegirRepartidor}
              onBorrar={borrarRepartidor}
              onEditar={abrirEditarRepartidor}
              onAbrirAcceso={abrirAcceso}
              onCambiarAsignacion={cambiarAsignacion}
              onElegirParaTodos={elegirRepartidorParaTodos}
            />
            <PanelRuta
              provincia={provincia}
              repartidorSel={repartidorSel}
              ruta={ruta}
              puntos={puntos}
              resumen={resumen}
              isAdmin={isAdmin}
              cargandoRuta={cargandoRuta}
              geocodificando={geocodificando}
              progreso={progreso}
              exportandoRuta={exportandoRuta}
              busquedaRuta={busquedaRuta}
              paradasFiltradas={paradasFiltradas}
              paradasSinUbicar={paradasSinUbicar}
              errorCoordenadas={errorCoordenadas}
              onBusqueda={setBusquedaRuta}
              onCopiar={copiarRuta}
              onExportar={exportarRuta}
              onPrepararCoordenadas={prepararCoordenadasDeProvincia}
              onReintentarCoordenadas={prepararCoordenadasDeProvincia}
              onCambiarSalida={cambiarSalida}
              onNuevaBase={() => {
                setNuevaBase({ nombre: "", direccion: "", lat: "", lon: "" });
                setResultadosBase([]);
                setRespaldoBase(false);
                setResultadoSel(null);
                setErrorBase(null);
                setErrorConReintento(false);
                setConfirmacion(null);
              }}
              onEditarBase={editarBase}
              onEditarCabecera={editarCabecera}
              onBorrarBase={borrarBase}
              onCorregir={abrirCorreccion}
            />
          </div>
        )}
      </div>

      <DialogoCorreccion
        correccion={correccion}
        guardando={guardandoCorreccion}
        buscando={buscandoCoordenadas}
        onDireccion={(valor) =>
          setCorreccion((actual) =>
            actual ? { ...actual, direccion: valor } : actual
          )
        }
        onLat={(valor) =>
          setCorreccion((actual) => (actual ? { ...actual, lat: valor } : actual))
        }
        onLon={(valor) =>
          setCorreccion((actual) => (actual ? { ...actual, lon: valor } : actual))
        }
        onBuscar={buscarEnMapa}
        onGuardar={guardarCorreccion}
        onDescartar={descartarCorreccion}
        onCerrar={() => setCorreccion(null)}
      />

      <DialogoBase
        nuevaBase={nuevaBase}
        resultados={resultadosBase}
        respaldo={respaldoBase}
        resultadoSel={resultadoSel}
        errorBase={errorBase}
        errorConReintento={errorConReintento}
        buscando={buscandoBase}
        guardando={guardandoBase}
        provincia={provincia}
        onNombre={(valor) => {
          setNuevaBase((actual) =>
            actual ? { ...actual, nombre: valor } : actual
          );
          setErrorBase(null);
          setErrorConReintento(false);
        }}
        onDireccion={(valor) => {
          setNuevaBase((actual) =>
            actual ? { ...actual, direccion: valor } : actual
          );
          setResultadosBase([]);
          setRespaldoBase(false);
          setResultadoSel(null);
          setErrorBase(null);
          setErrorConReintento(false);
        }}
        onLat={(valor) => {
          setNuevaBase((actual) => (actual ? { ...actual, lat: valor } : actual));
          // Con coordenadas a mano el lugar elegido ya no manda.
          setResultadoSel(null);
        }}
        onLon={(valor) => {
          setNuevaBase((actual) => (actual ? { ...actual, lon: valor } : actual));
          // Con coordenadas a mano el lugar elegido ya no manda.
          setResultadoSel(null);
        }}
        onBuscar={buscarBase}
        onReintentar={buscarBase}
        onElegir={elegirResultado}
        onGuardar={guardarBase}
        onCerrar={() => {
          setNuevaBase(null);
          setConfirmacion(null);
        }}
      />

      <DialogoAcceso
        acceso={acceso}
        creando={creandoAcceso}
        onUsuario={(valor) =>
          setAcceso((actual) =>
            actual ? { ...actual, username: valor } : actual
          )
        }
        onPassword={(valor) =>
          setAcceso((actual) =>
            actual ? { ...actual, password: valor } : actual
          )
        }
        onCrear={crearAcceso}
        onCerrar={() => setAcceso(null)}
      />

      <DialogoRepartidor
        editado={repartidorEditado}
        guardando={guardandoRepartidor}
        onNombre={(valor) =>
          setRepartidorEditado((actual) =>
            actual ? { ...actual, nombre: valor } : actual
          )
        }
        onGuardar={guardarRepartidor}
        onCerrar={() => setRepartidorEditado(null)}
      />

      <DialogoConfirmacion
        confirmacion={confirmacion}
        onCerrar={() => setConfirmacion(null)}
      />
    </main>
  );
}
