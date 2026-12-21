export type QuizDifficulty = 'junior' | 'mid' | 'senior';

export interface QuizQuestion {
  id: number;
  question: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
  difficulty: QuizDifficulty;
  weight: 1 | 2 | 3;
}

export interface TechQuiz {
  slug: string;
  name: string;
  emoji: string;
  description: string;
  timeMinutes: number;
  questions: QuizQuestion[];
  jobsSlug: string;
  salariesSlug?: string;
}

export const QUIZ_DIFFICULTY_WEIGHT: Record<QuizDifficulty, 1 | 2 | 3> = {
  junior: 1,
  mid: 2,
  senior: 3,
};

export interface WeightedQuizScore {
  earnedPoints: number;
  maxPoints: number;
  correctCount: number;
  totalCount: number;
  percentage: number;
  levelText: 'Junior' | 'Mid / Intermedio' | 'Senior';
  levelSlug: 'junior' | 'mid' | 'senior';
}

export function computeWeightedQuizScore(
  quiz: TechQuiz,
  selectedAnswers: Record<number, number>
): WeightedQuizScore {
  let earnedPoints = 0;
  let maxPoints = 0;
  let correctCount = 0;

  for (const q of quiz.questions) {
    const w = q.weight || QUIZ_DIFFICULTY_WEIGHT[q.difficulty] || 1;
    maxPoints += w;
    if (selectedAnswers[q.id] === q.correctAnswer) {
      earnedPoints += w;
      correctCount += 1;
    }
  }

  const percentage = maxPoints > 0 ? Math.round((earnedPoints / maxPoints) * 100) : 0;
  let levelText: WeightedQuizScore['levelText'] = 'Junior';
  let levelSlug: WeightedQuizScore['levelSlug'] = 'junior';
  if (percentage >= 75) {
    levelText = 'Senior';
    levelSlug = 'senior';
  } else if (percentage >= 45) {
    levelText = 'Mid / Intermedio';
    levelSlug = 'mid';
  }

  return {
    earnedPoints,
    maxPoints,
    correctCount,
    totalCount: quiz.questions.length,
    percentage,
    levelText,
    levelSlug,
  };
}

export const QUIZZES: Record<string, TechQuiz> = {
  python: {
    slug: 'python',
    name: 'Test de Nivel Python',
    emoji: '🐍',
    description: 'Evalúa tus conocimientos en estructuras de datos, decoradores, generadores, async y concurrencia en Python.',
    timeMinutes: 6,
    jobsSlug: 'python',
    salariesSlug: 'python',
    questions: [
      { id: 1, difficulty: 'junior', weight: 1, question: '¿Qué devuelve la expresión [x * 2 for x in range(3)]?', options: ['[0, 1, 2]', '[0, 2, 4]', '[2, 4, 6]', '(0, 2, 4)'], correctAnswer: 1, explanation: 'range(3) genera 0, 1, 2. Al multiplicar cada número por 2 se obtiene la lista [0, 2, 4].' },
      { id: 2, difficulty: 'junior', weight: 1, question: '¿Cuál es la diferencia principal entre una lista y una tupla en Python?', options: ['Las listas son inmutables y las tuplas mutables', 'Las listas son mutables y las tuplas inmutables', 'Las tuplas solo aceptan números', 'No hay diferencia'], correctAnswer: 1, explanation: 'Las listas permiten modificar sus elementos tras la creación; las tuplas son inmutables.' },
      { id: 3, difficulty: 'mid', weight: 2, question: '¿Qué palabra clave se usa para crear un generador en lugar de una función regular?', options: ['return', 'yield', 'generate', 'async'], correctAnswer: 1, explanation: 'La instrucción yield pausa la ejecución de la función y devuelve un valor al iterador sin destruir el estado interno.' },
      { id: 4, difficulty: 'senior', weight: 3, question: '¿Qué es el GIL (Global Interpreter Lock) en CPython?', options: ['Un acelerador de la CPU', 'Un mutex que impide la ejecución simultánea de múltiples hilos en bytecode Python', 'El compilador Just-In-Time', 'Un gestor de paquetes'], correctAnswer: 1, explanation: 'El GIL asegura que solo un hilo del intérprete ejecute bytecode de Python a la vez.' },
      { id: 5, difficulty: 'junior', weight: 1, question: '¿Cómo se manejan excepciones múltiples en un solo bloque try en Python?', options: ['except (ValueError, TypeError):', 'except ValueError | TypeError:', 'catch (ValueError, TypeError):', 'except [ValueError, TypeError]:'], correctAnswer: 0, explanation: 'Se pasa una tupla con los tipos de excepciones entre paréntesis en la sentencia except.' },
      { id: 6, difficulty: 'mid', weight: 2, question: '¿Para qué sirve @functools.wraps en un decorador Python?', options: ['Acelera la ejecución en C', 'Preserva __name__ y __doc__ de la función original decorada', 'Evita excepciones de memoria', 'Convierte la función en corrutina'], correctAnswer: 1, explanation: '@functools.wraps copia los metadatos de la función envuelta hacia el wrapper.' },
      { id: 7, difficulty: 'mid', weight: 2, question: '¿Qué estructura tiene búsqueda promedio O(1) por clave o pertenencia en Python?', options: ['list', 'tuple', 'set / dict', 'deque'], correctAnswer: 2, explanation: 'set y dict usan tablas hash internas con complejidad promedio O(1).' },
      { id: 8, difficulty: 'senior', weight: 3, question: 'En Python asyncio, ¿cuándo conviene usar ProcessPoolExecutor frente a ThreadPoolExecutor?', options: ['Para tareas CPU-bound intensivas que requieren evitar el GIL', 'Para peticiones HTTP simples', 'Para lecturas pequeñas de Redis', 'Nunca en Linux'], correctAnswer: 0, explanation: 'ProcessPoolExecutor lanza subprocesos separados que aprovechan múltiples núcleos sin contención del GIL.' },
    ],
  },
  javascript: {
    slug: 'javascript',
    name: 'Test de Nivel JavaScript / ES6+',
    emoji: '🟨',
    description: 'Comprueba tu dominio de closures, promesas, event loop, prototipos y concurrencia en JavaScript moderno.',
    timeMinutes: 6,
    jobsSlug: 'javascript',
    salariesSlug: 'javascript',
    questions: [
      { id: 1, difficulty: 'junior', weight: 1, question: '¿Cuál es el resultado de typeof NaN en JavaScript?', options: ['"undefined"', '"nan"', '"number"', '"object"'], correctAnswer: 2, explanation: 'En ECMAScript, NaN pertenece al tipo numérico primitivo.' },
      { id: 2, difficulty: 'junior', weight: 1, question: '¿Qué diferencia hay entre == y ===?', options: ['No hay ninguna diferencia', '== compara tipo y valor; === solo valor', '=== compara valor y tipo sin coerción implícita', '=== convierte ambos a texto'], correctAnswer: 2, explanation: 'El operador de igualdad estricta (===) no realiza coerción implícita.' },
      { id: 3, difficulty: 'mid', weight: 2, question: '¿Qué es un closure en JavaScript?', options: ['Una función que no devuelve nada', 'Una función que recuerda el ámbito léxico donde fue creada', 'Un error de compilación', 'Un método de arrays'], correctAnswer: 1, explanation: 'Un closure conserva acceso a las variables de su ámbito léxico exterior.' },
      { id: 4, difficulty: 'senior', weight: 3, question: '¿En qué orden se ejecutan las microtareas (Promises) y macrotareas (setTimeout)?', options: ['Las macrotareas antes que microtareas', 'Las microtareas se vacían por completo antes de la siguiente macrotarea del Event Loop', 'Al azar', 'Depende del sistema operativo'], correctAnswer: 1, explanation: 'La cola de microtareas tiene prioridad inmediata al vaciar el call stack.' },
      { id: 5, difficulty: 'mid', weight: 2, question: '¿Qué hace Object.freeze(obj)?', options: ['Elimina el objeto', 'Impide modificar, añadir o borrar propiedades directas del objeto', 'Convierte en JSON', 'Lo clona profundamente'], correctAnswer: 1, explanation: 'Object.freeze impide mutaciones superficiales sobre el objeto.' },
      { id: 6, difficulty: 'mid', weight: 2, question: '¿Qué devuelve Promise.allSettled([p1, p2]) si p1 se resuelve y p2 rechaza?', options: ['Rechaza inmediatamente', 'Resuelve con un array describiendo el estado (fulfilled/rejected) de todas las promesas', 'Devuelve undefined', 'Lanza un TypeError'], correctAnswer: 1, explanation: 'A diferencia de Promise.all, allSettled espera a que todas terminen sin abortar.' },
      { id: 7, difficulty: 'senior', weight: 3, question: '¿Cuál es la ventaja de WeakMap respecto a Map en gestión de memoria?', options: ['Permite iterar sus claves rápido', 'No impide que el Garbage Collector libere objetos usados como clave', 'Soporta primitivos como clave', 'Persiste en localStorage'], correctAnswer: 1, explanation: 'WeakMap mantiene referencias débiles a sus claves objeto permitiendo liberar memoria automáticamente.' },
      { id: 8, difficulty: 'junior', weight: 1, question: '¿Qué operador evita que 0 o "" sean sustituidos por un valor por defecto?', options: ['|| (OR lógico)', '?? (Nullish coalescing)', '&&', '?:'], correctAnswer: 1, explanation: '?? únicamente aplica fallback ante null o undefined.' },
    ],
  },
  react: {
    slug: 'react',
    name: 'Test de Nivel React.js',
    emoji: '⚛️',
    description: 'Valida tu nivel de React: Hooks, Virtual DOM, Server Components, memoización y rendimiento.',
    timeMinutes: 6,
    jobsSlug: 'react',
    salariesSlug: 'react',
    questions: [
      { id: 1, difficulty: 'junior', weight: 1, question: '¿Para qué sirve el Hook useEffect en React?', options: ['Para crear estados locales', 'Para ejecutar efectos secundarios (APIs, suscripciones, DOM)', 'Para mejorar CSS', 'Para enrutar'], correctAnswer: 1, explanation: 'useEffect sincroniza el componente con sistemas externos.' },
      { id: 2, difficulty: 'junior', weight: 1, question: '¿Cuál es el propósito de la prop "key" en listas de React?', options: ['Dar estilo CSS', 'Ayudar a React a identificar elementos modificados, añadidos o eliminados', 'Definir el ID SQL', 'No es necesaria'], correctAnswer: 1, explanation: 'Las keys estables permiten al reconciliador reutilizar nodos sin remounts innecesarios.' },
      { id: 3, difficulty: 'mid', weight: 2, question: '¿Cuándo deberías usar useCallback?', options: ['En todas las funciones', 'Al pasar callbacks estables a hijos memoizados o dependencias de efectos', 'Para fetch automático', 'En Server Components'], correctAnswer: 1, explanation: 'useCallback preserva la referencia entre renders para evitar trabajo redundante en hijos memoizados.' },
      { id: 4, difficulty: 'senior', weight: 3, question: '¿Qué diferencia principal hay entre React Server Components (RSC) y SSR clásico?', options: ['RSC solo funciona offline', 'RSC no envía su propio código JS ni hidratación al cliente', 'RSC prohíbe async/await', 'SSR no genera HTML'], correctAnswer: 1, explanation: 'RSC se queda en servidor reduciendo el bundle enviado al navegador.' },
      { id: 5, difficulty: 'mid', weight: 2, question: '¿Qué problema resuelve useReducer frente a useState?', options: ['Acelera red', 'Estados complejos con múltiples transiciones interdependientes', 'Conecta a MySQL', 'Evita JSX'], correctAnswer: 1, explanation: 'useReducer centraliza transiciones deterministas complejas.' },
      { id: 6, difficulty: 'mid', weight: 2, question: '¿Por qué usar el índice del array como key rompe formularios cuando reordenas items?', options: ['Da error de sintaxis', 'React asocia el estado interno del DOM al índice en lugar del ítem real', 'Limpia CSS', 'No pasa props'], correctAnswer: 1, explanation: 'Si el índice cambia al insertar/ordenar, React reutiliza el nodo equivocado.' },
      { id: 7, difficulty: 'senior', weight: 3, question: '¿Para qué sirve useTransition en React 18+?', options: ['Animar SVG', 'Marcar actualizaciones de estado no urgentes como interrumpibles para no bloquear la UI', 'Cargar fuentes CSS', 'Hacer SSR'], correctAnswer: 1, explanation: 'startTransition mantiene inputs fluidos mientras React prepara el nuevo render en segundo plano.' },
      { id: 8, difficulty: 'junior', weight: 1, question: '¿Por qué es importante devolver una función de cleanup en useEffect?', options: ['Para limpiar timers, listeners o peticiones abortables al desmontar', 'Para compilar TSX', 'Para ordenar arrays', 'Es opcional siempre'], correctAnswer: 0, explanation: 'Previene fugas de memoria y condiciones de carrera entre renders.' },
    ],
  },
  sql: {
    slug: 'sql',
    name: 'Test de Nivel SQL y Bases de Datos',
    emoji: '🗄️',
    description: 'Evalúa índices B-Tree, JOINs, transacciones ACID, window functions y optimización de consultas.',
    timeMinutes: 6,
    jobsSlug: 'sql',
    salariesSlug: 'sql',
    questions: [
      { id: 1, difficulty: 'junior', weight: 1, question: '¿Qué devuelve un LEFT JOIN cuando no hay coincidencia en la tabla derecha?', options: ['Omite la fila izquierda', 'Devuelve la fila izquierda con NULL en columnas derechas', 'Lanza error SQL', 'Duplica filas'], correctAnswer: 1, explanation: 'LEFT JOIN conserva todas las filas de la izquierda.' },
      { id: 2, difficulty: 'junior', weight: 1, question: '¿Cuál es la diferencia entre WHERE y HAVING?', options: ['Son iguales', 'WHERE filtra filas antes de agrupar; HAVING filtra grupos tras GROUP BY', 'HAVING no usa memoria', 'WHERE solo acepta strings'], correctAnswer: 1, explanation: 'WHERE evalúa fila a fila; HAVING evalúa grupos agregados.' },
      { id: 3, difficulty: 'mid', weight: 2, question: '¿Qué propiedad ACID garantiza que una transacción se ejecute entera o no surta efecto?', options: ['Consistencia', 'Aislamiento', 'Atomicidad', 'Durabilidad'], correctAnswer: 2, explanation: 'Atomicidad asegura rollback completo si falla algún paso.' },
      { id: 4, difficulty: 'senior', weight: 3, question: '¿Cómo funciona la regla del prefijo izquierdo en un índice compuesto (a, b)?', options: ['Optimiza filtros por b solo', 'Optimiza filtros por (a) o (a, b), pero no b aislado sin a', 'Bloquea inserts', 'Solo funciona en NULLs'], correctAnswer: 1, explanation: 'El B-Tree está ordenado primero por `a` y después por `b`.' },
      { id: 5, difficulty: 'mid', weight: 2, question: '¿Qué comando inspecciona el plan de ejecución real y uso de índices?', options: ['SHOW TABLES', 'EXPLAIN / EXPLAIN ANALYZE', 'DESCRIBE', 'TRUNCATE'], correctAnswer: 1, explanation: 'Muestra índices usados, joins y full-scans.' },
      { id: 6, difficulty: 'senior', weight: 3, question: '¿Por qué `WHERE LOWER(email) = ...` suele impedir el uso de un índice normal en `email`?', options: ['No es válido SQL', 'Aplicar una función sobre la columna impide usar el B-Tree salvo índice funcional/columna generada', 'Slow query cache', 'Solo falla en JOINs'], correctAnswer: 1, explanation: 'Las expresiones sobre columnas no son sargables sin índice generado.' },
      { id: 7, difficulty: 'mid', weight: 2, question: '¿Qué ventaja ofrece keyset pagination (`WHERE id < last_id LIMIT 20`) frente a `OFFSET 50000`?', options: ['Menos SQL', 'Evita escanear y descartar 50.000 filas manteniendo latencia O(log N)', 'Permite COUNT(*)', 'Solo ordena texto'], correctAnswer: 1, explanation: 'Keyset/seek pagination salta directo vía B-Tree.' },
      { id: 8, difficulty: 'senior', weight: 3, question: '¿Para qué sirve `SELECT ... FOR UPDATE` dentro de una transacción?', options: ['Borrar filas', 'Bloquear las filas leídas contra escritura concurrente hasta el COMMIT/ROLLBACK', 'Crear índice', 'Leer caché'], correctAnswer: 1, explanation: 'Evita race conditions en saldos, inventarios o webhooks idempotentes.' },
    ],
  },
  aws: {
    slug: 'aws',
    name: 'Test de Nivel AWS & Cloud Architecture',
    emoji: '☁️',
    description: 'Pon a prueba tus conocimientos en IAM, VPC, EC2, S3, Lambda, alta disponibilidad y redes en AWS.',
    timeMinutes: 6,
    jobsSlug: 'aws',
    salariesSlug: 'aws',
    questions: [
      { id: 1, difficulty: 'junior', weight: 1, question: '¿Qué principio de seguridad debe guiar siempre los permisos en AWS IAM?', options: ['Admin global', 'Principio de mínimo privilegio', 'Compartir root keys', 'Políticas wildcard `*`'], correctAnswer: 1, explanation: 'Conceder únicamente los permisos estrictamente necesarios.' },
      { id: 2, difficulty: 'mid', weight: 2, question: '¿Para qué se utilizan subredes privadas en una VPC?', options: ['Exponer bases sin firewall', 'Aislar bases de datos y backends sin IP pública entrante desde Internet', 'Reducir coste S3', 'Sustituir Security Groups'], correctAnswer: 1, explanation: 'No tienen ruta hacia un Internet Gateway directo.' },
      { id: 3, difficulty: 'senior', weight: 3, question: '¿Diferencia clave entre Security Groups y Network ACLs (NACL)?', options: ['Security Groups son stateful por instancia; NACL son stateless por subred', 'Ambos son stateless', 'Security Groups bloquean por DENY', 'Son idénticos'], correctAnswer: 0, explanation: 'SG permite tráfico de respuesta automáticamente; NACL requiere reglas inbound/outbound.' },
      { id: 4, difficulty: 'junior', weight: 1, question: '¿Qué servicio serverless ejecuta código bajo demanda por eventos sin gestionar servidores?', options: ['Amazon EC2', 'AWS Lambda', 'Amazon EBS', 'Amazon RDS'], correctAnswer: 1, explanation: 'AWS Lambda escala automáticamente por invocación.' },
      { id: 5, difficulty: 'mid', weight: 2, question: '¿Cómo lograr alta disponibilidad con failover automático en Amazon RDS?', options: ['Read Replicas misma AZ', 'Multi-AZ con réplica síncrona en otra zona', 'Aumentar disco EBS', 'Instancias Spot'], correctAnswer: 1, explanation: 'Multi-AZ mantiene standby síncrono con conmutación automática.' },
      { id: 6, difficulty: 'mid', weight: 2, question: '¿Cómo permitir que una instancia EC2 acceda a un bucket S3 privado sin guardar Access Keys en disco?', options: ['En variables locales .env', 'Asignando un IAM Instance Profile (Rol IAM) a la instancia', 'Haciendo el bucket público', 'Por SSH'], correctAnswer: 1, explanation: 'Los roles IAM emiten credenciales temporales rotadas vía metadata service IMDSv2.' },
      { id: 7, difficulty: 'senior', weight: 3, question: '¿Para qué usar un VPC Endpoint (Gateway Endpoint) hacia S3 desde subredes privadas?', options: ['Reducir costes de NAT Gateway y mantener tráfico dentro de la red privada AWS', 'Acelerar DNS público', 'Crear backups manuales', 'Sustituir CloudFront'], correctAnswer: 0, explanation: 'Evita costes por GB procesado a través de NAT Gateway.' },
      { id: 8, difficulty: 'junior', weight: 1, question: '¿Qué servicio protege aplicaciones web frente a ataques L7 como SQLi y XSS antes del ALB?', options: ['AWS Config', 'AWS WAF', 'Amazon CloudWatch', 'AWS KMS'], correctAnswer: 1, explanation: 'AWS WAF filtra tráfico HTTP malicioso en CloudFront o ALB.' },
    ],
  },
  typescript: {
    slug: 'typescript',
    name: 'Test de Nivel TypeScript',
    emoji: '🔷',
    description: 'Evalúa genéricos, utility types, narrowing, infer y diseño de contratos estrictos en TypeScript.',
    timeMinutes: 6,
    jobsSlug: 'typescript',
    salariesSlug: 'typescript',
    questions: [
      { id: 1, difficulty: 'junior', weight: 1, question: '¿Diferencia entre `unknown` y `any` en TypeScript?', options: ['Son sinónimos', '`unknown` exige narrowing o validación antes de operar sobre el valor; `any` desactiva el chequeo', '`unknown` es solo runtime', '`any` es más seguro'], correctAnswer: 1, explanation: '`unknown` preserva la seguridad de tipos obligando a comprobar el tipo antes de usarlo.' },
      { id: 2, difficulty: 'junior', weight: 1, question: '¿Qué hace el utility type `Partial<T>`?', options: ['Elimina campos', 'Convierte todas las propiedades de T en opcionales', 'Hace campos readonly', 'Extrae las claves'], correctAnswer: 1, explanation: 'Construye un tipo con todas las propiedades de T marcadas como `?`.' },
      { id: 3, difficulty: 'mid', weight: 2, question: '¿Qué ventaja tiene usar uniones discriminadas (`discriminated unions`) con campo `kind` o `status`?', options: ['Reduce bundle JS', 'Permite exhaustividad con switch/narrowing seguro en compilación', 'Convierte a JSON', 'Mejora CSS'], correctAnswer: 1, explanation: 'TypeScript estrecha automáticamente cada rama por su literal discriminante.' },
      { id: 4, difficulty: 'mid', weight: 2, question: '¿Para qué sirve `satisfies` en TypeScript 4.9+?', options: ['Importar módulos', 'Validar que una expresión cumple un tipo sin ensanchar ni perder los tipos literales inferidos', 'Declarar clases', 'Lanzar excepciones'], correctAnswer: 1, explanation: '`satisfies` verifica conformidad manteniendo inferencia precisa de propiedades.' },
      { id: 5, difficulty: 'senior', weight: 3, question: '¿Qué papel cumple `never` en comprobaciones exhaustivas (`assertNever`)?', options: ['Tipo vacío para errores de compilación si falta manejar un caso de una unión', 'Igual a null', 'Igual a void', 'Solo bucles'], correctAnswer: 0, explanation: 'Si se añade un variante nuevo a una unión, asignar a `never` falla en build time.' },
      { id: 6, difficulty: 'senior', weight: 3, question: '¿Cómo funciona `infer` dentro de tipos condicionales `T extends Promise<infer U> ? U : T`?', options: ['Ejecuta promesas', 'Captura y nombra dinámicamente un subtipo dentro de la condición', 'Compila JS antiguo', 'Ignora genéricos'], correctAnswer: 1, explanation: 'Extrae el tipo resuelto interno de wrappers genéricos.' },
      { id: 7, difficulty: 'mid', weight: 2, question: '¿Qué diferencia `Pick<T, "id" | "name">` de `Omit<T, "secret">`?', options: ['Pick selecciona solo esas claves; Omit excluye las indicadas', 'Son idénticos', 'Solo funcionan en interfaces', 'Devuelven arrays'], correctAnswer: 0, explanation: 'Utility types complementarios para proyectar subconjuntos de propiedades.' },
      { id: 8, difficulty: 'junior', weight: 1, question: '¿Qué son las guardas de tipo personalizadas (`val is string`)?', options: ['Tests Jest', 'Funciones booleanas que indican al compilador qué tipo queda garantizado en la rama true', 'Comentarios JSDoc', 'Decoradores'], correctAnswer: 1, explanation: 'Type predicates habilitan narrowing reutilizable y limpio.' },
    ],
  },
  node: {
    slug: 'node',
    name: 'Test de Nivel Node.js',
    emoji: '🟩',
    description: 'Mide tu dominio de Event Loop, Streams, Worker Threads, seguridad de APIs y manejo de errores en Node.js.',
    timeMinutes: 6,
    jobsSlug: 'node',
    salariesSlug: 'node',
    questions: [
      { id: 1, difficulty: 'junior', weight: 1, question: '¿Por qué debes evitar métodos `*Sync` (ej. `fs.readFileSync`) en rutas HTTP de producción?', options: ['No funcionan en Linux', 'Bloquean el Event Loop único atendiendo a todos los usuarios simultáneos', 'Consumen disco extra', 'No devuelven strings'], correctAnswer: 1, explanation: 'Cualquier operación síncrona congela la atención concurrente.' },
      { id: 2, difficulty: 'mid', weight: 2, question: '¿Para qué usar Streams (`pipeline`) al descargar archivos CSV o logs grandes?', options: ['Más líneas de código', 'Procesar en chunks con memoria constante O(1) evitando picos OOM', 'Encriptar JSON', 'Evitar async'], correctAnswer: 1, explanation: 'Streams controlan backpressure y evitan cargar buffers enteros en RAM.' },
      { id: 3, difficulty: 'mid', weight: 2, question: '¿Cuál es la diferencia práctica entre `process.nextTick()` y `setImmediate()`?', options: ['Igual comportamiento', '`nextTick` se ejecuta antes de continuar la fase actual del Event Loop; `setImmediate` en la fase check siguiente', '`setImmediate` es bloqueante', '`nextTick` solo en browser'], correctAnswer: 1, explanation: 'Un bucle recursivo de `nextTick` puede causar I/O starvation.' },
      { id: 4, difficulty: 'senior', weight: 3, question: '¿Cuándo usar `worker_threads` frente a `async/await` tradicional en Node.js?', options: ['Para consultas MySQL', 'Para cálculo CPU intensivo (criptografía custom, parsing pesado) sin bloquear el hilo principal', 'Para static assets', 'Siempre para Express'], correctAnswer: 1, explanation: 'El I/O asíncrono ya va en libuv/OS; CPU intensivo necesita Worker Threads.' },
      { id: 5, difficulty: 'junior', weight: 1, question: '¿Qué parámetro es clave usar en `crypto.timingSafeEqual` al verificar firmas HMAC?', options: ['Dos strings JSON', 'Dos Buffers de exactamente igual longitud para evitar timing attacks', 'Números', 'Base64 sin padding'], correctAnswer: 1, explanation: 'Exige buffers de idéntica longitud para comparación en tiempo constante.' },
      { id: 6, difficulty: 'mid', weight: 2, question: '¿Por qué limitar el tamaño del body JSON en APIs Node (`readRequestBodyWithLimit`)?', options: ['Estética', 'Prevenir ataques DoS por agotamiento de memoria RAM', 'Requerimiento HTTP/2', 'Evitar CORS'], correctAnswer: 1, explanation: 'Un payload malicioso gigante sin cota derriba el proceso PM2/Node.' },
      { id: 7, difficulty: 'senior', weight: 3, question: '¿Qué problema resuelve PM2 cluster mode / Nginx load balancer?', options: ['Comprime CSS', 'Aprovecha múltiples vCPUs lanzando workers independientes con zero-downtime reload', 'Sustituye TLS', 'Evita SQL'], correctAnswer: 1, explanation: 'Un proceso Node estándar solo ocupa 1 core de CPU.' },
      { id: 8, difficulty: 'junior', weight: 1, question: '¿Cómo propagar el contexto de cancelación hacia un `fetch` en Node 20?', options: ['setTimeout', 'AbortController / AbortSignal.timeout()', 'process.exit', 'Buffer.alloc'], correctAnswer: 1, explanation: 'AbortSignal cancela sockets colgados evitando fugas de recursos.' },
    ],
  },
  java: {
    slug: 'java',
    name: 'Test de Nivel Java & Spring Boot',
    emoji: '☕',
    description: 'Evalúa JVM, Streams, concurrencia, Virtual Threads (Java 21), Spring @Transactional e inyección de dependencias.',
    timeMinutes: 6,
    jobsSlug: 'java',
    salariesSlug: 'java',
    questions: [
      { id: 1, difficulty: 'junior', weight: 1, question: '¿Por qué sobrescribir `equals()` obliga a sobrescribir `hashCode()`?', options: ['Solo estilo', 'Colecciones hash (`HashMap`/`HashSet`) requieren que objetos iguales tengan idéntico hashCode', 'Error de compilación si no', 'Por Spring MVC'], correctAnswer: 1, explanation: 'Sin `hashCode()` consistente, `HashMap` busca en el bucket incorrecto.' },
      { id: 2, difficulty: 'junior', weight: 1, question: '¿Qué significa que `String` es inmutable en Java?', options: ['No tiene métodos', 'Su valor no cambia tras crearse; concatenar crea instancias nuevas (salvo StringBuilder)', 'Es primitivo', 'Solo vive en stack'], correctAnswer: 1, explanation: 'Permite String Pool seguro y thread-safety natural.' },
      { id: 3, difficulty: 'mid', weight: 2, question: 'En Spring, ¿qué sucede si un método `@Transactional` llama internamente (`this.otroMetodo()`) a otro método `@Transactional` de la misma clase?', options: ['Abre transacción nueva', 'La anotación interna no se intercepta porque Spring usa proxies AOP en llamadas externas', 'Lanza SQL error', 'Hace commit inmediato'], correctAnswer: 1, explanation: 'Self-invocation salta el proxy AOP de Spring.' },
      { id: 4, difficulty: 'mid', weight: 2, question: '¿Ventaja de inyección por constructor frente a `@Autowired` sobre atributos?', options: ['Más lenta', 'Permite campos `final`, facilita testing unitario sin contexto Spring y evita dependencias ocultas', 'Obliga a XML', 'Desactiva singletons'], correctAnswer: 1, explanation: 'Asegura invariantes desde la construcción del bean.' },
      { id: 5, difficulty: 'senior', weight: 3, question: '¿Qué aportan los Virtual Threads (Project Loom, Java 21)?', options: ['Compilación JS', 'Hilos ligeros gestionados por la JVM que escalan decenas de miles de operaciones I/O bloqueantes', 'Sin Garbage Collector', 'Solo gráficos'], correctAnswer: 1, explanation: 'Desacoplan hilos Java de threads pesados del SO al esperar I/O.' },
      { id: 6, difficulty: 'senior', weight: 3, question: '¿Cómo evitar el problema N+1 queries en JPA/Hibernate?', options: ['Usar EAGER en todo', 'Usar JOIN FETCH en JPQL, @EntityGraph o DTO projections', 'Desactivar caché', 'Poner Thread.sleep'], correctAnswer: 1, explanation: 'Permite traer las relaciones necesarias en una única query optimizada.' },
      { id: 7, difficulty: 'mid', weight: 2, question: '¿Qué hace `Optional.orElseGet(supplier)` frente a `orElse(val)`?', options: ['Idéntico', '`orElseGet` evalúa el fallback de forma perezosa solo cuando el Optional está vacío', 'Lanza siempre excepción', 'Crea hilos'], correctAnswer: 1, explanation: '`orElse` evalúa la expresión incluso si el valor existe.' },
      { id: 8, difficulty: 'junior', weight: 1, question: '¿Para qué sirve `record` desde Java 16+?', options: ['Crear archivos', 'Definir DTOs inmutables concisos con constructor, getters, equals, hashCode y toString autogenerados', 'Sustituir MySQL', 'Streams binarios'], correctAnswer: 1, explanation: 'Reduce boilerplate en modelos de datos y respuestas.' },
    ],
  },
  docker: {
    slug: 'docker',
    name: 'Test de Nivel Docker & Contenedores',
    emoji: '🐳',
    description: 'Evalúa Dockerfile multi-stage, optimización de caché de capas, redes bridge, seguridad rootless y Compose.',
    timeMinutes: 5,
    jobsSlug: 'docker',
    salariesSlug: 'docker',
    questions: [
      { id: 1, difficulty: 'junior', weight: 1, question: '¿Para qué sirve el archivo `.dockerignore`?', options: ['Apagar contenedores', 'Excluir `node_modules`, `.git` o secretos del contexto enviado al daemon durante `docker build`', 'Instalar Node', 'Definir puertos'], correctAnswer: 1, explanation: 'Acelera el build y evita filtrar secretos dentro de la imagen.' },
      { id: 2, difficulty: 'mid', weight: 2, question: '¿Por qué copiar primero `package*.json` y ejecutar `npm ci` antes de `COPY . .`?', options: ['Estética', 'Reutilizar la capa cacheada de dependencias mientras no cambie el lockfile', 'Para usar menos RAM', 'Por límite de Nginx'], correctAnswer: 1, explanation: 'Optimiza drásticamente tiempos de CI/CD.' },
      { id: 3, difficulty: 'mid', weight: 2, question: '¿Ventaja clave de los builds multi-stage (`AS builder`)?', options: ['Permiten compilar en imagen con SDK y copiar solo artefactos a una imagen runtime mínima segura', 'Crean dos contenedores', 'Sustituyen Compose', 'Activan TLS'], correctAnswer: 0, explanation: 'Reduce tamaño de imagen y superficie de ataque.' },
      { id: 4, difficulty: 'senior', weight: 3, question: '¿Por qué definir directiva `USER node` o UID no-root en producción?', options: ['Acelera red', 'Mitiga escalado de privilegios si un atacante explota la aplicación dentro del contenedor', 'Obligatorio en JSON', 'Habilita DNS'], correctAnswer: 1, explanation: 'Principio de mínimo privilegio en runtime.' },
      { id: 5, difficulty: 'junior', weight: 1, question: '¿Diferencia entre `CMD` y `ENTRYPOINT` en un Dockerfile?', options: ['Ninguna', '`ENTRYPOINT` define el binario base fijo; `CMD` aporta argumentos por defecto sobreescribibles al arrancar', '`CMD` corre en build', '`RUN` sustituye ambos'], correctAnswer: 1, explanation: 'Combinarlos permite parametrizar la CLI del contenedor.' },
      { id: 6, difficulty: 'mid', weight: 2, question: '¿Cómo persisten los datos de MySQL si eliminas el contenedor?', options: ['En `/tmp`', 'Mediante Docker Volumes nombrados o bind mounts en el host', 'En variables ENV', 'En caché HTTP'], correctAnswer: 1, explanation: 'La capa writable del contenedor es efímera.' },
      { id: 7, difficulty: 'senior', weight: 3, question: '¿Diferencia entre forma exec `CMD ["node", "server.js"]` y forma shell `CMD node server.js`?', options: ['Mismo PID', 'Forma exec convierte a la app en PID 1 recibiendo señales SIGTERM limpias para graceful shutdown', 'Shell es más segura', 'Exec no lee env'], correctAnswer: 1, explanation: 'Sin señal SIGTERM directa, `docker stop` espera timeout y mata con SIGKILL.' },
      { id: 8, difficulty: 'junior', weight: 1, question: '¿Para qué sirve `HEALTHCHECK`?', options: ['Ver disco duro', 'Permitir al orquestador saber si la app responde correctamente, no solo si el proceso existe', 'Crear redes', 'Limpiar caché'], correctAnswer: 1, explanation: 'Detecta deadlocks o dependencias caídas.' },
    ],
  },
  kubernetes: {
    slug: 'kubernetes',
    name: 'Test de Nivel Kubernetes (K8s)',
    emoji: '☸️',
    description: 'Mide tu conocimiento en Pods, Deployments, Services, Probes, HPA, ConfigMaps y seguridad en clústeres.',
    timeMinutes: 6,
    jobsSlug: 'kubernetes',
    salariesSlug: 'kubernetes',
    questions: [
      { id: 1, difficulty: 'junior', weight: 1, question: '¿Diferencia entre `livenessProbe` y `readinessProbe`?', options: ['Igual función', '`liveness` reinicia un pod bloqueado; `readiness` saca al pod del Service hasta estar listo para tráfico', 'Solo en Jobs', 'Para DNS externo'], correctAnswer: 1, explanation: 'Readiness evita errores 502 durante arranques o sobrecargas.' },
      { id: 2, difficulty: 'junior', weight: 1, question: '¿Por qué no debes desplegar Pods sueltos sino `Deployment`?', options: ['Cuestan dinero', 'Deployment gestiona ReplicaSets, rolling updates, rollbacks y auto-curación de réplicas', 'Pods no tienen red', 'Por YAML'], correctAnswer: 1, explanation: 'Garantiza disponibilidad ante fallos de nodo.' },
      { id: 3, difficulty: 'mid', weight: 2, question: '¿Diferencia entre `requests` y `limits` de CPU/Memoria en un contenedor?', options: ['Son alias', '`requests` garantiza recursos al scheduler; `limits` fija el techo (OOMKill en RAM si se excede)', 'Solo para logs', 'Solo en Ingress'], correctAnswer: 1, explanation: 'Permite scheduling estable y protege nodos vecinos.' },
      { id: 4, difficulty: 'mid', weight: 2, question: '¿Qué componente expone rutas HTTP/HTTPS externas por dominio y path hacia Services internos?', options: ['DaemonSet', 'Ingress (e Ingress Controller)', 'ConfigMap', 'CronJob'], correctAnswer: 1, explanation: 'Ingress gestiona TLS y enrutamiento L7.' },
      { id: 5, difficulty: 'senior', weight: 3, question: '¿Para qué sirve un `PodDisruptionBudget` (PDB)?', options: ['Limitar RAM', 'Garantizar un número mínimo de réplicas disponibles durante mantenimientos/drenado voluntario de nodos', 'Guardar claves', 'Medir latencia'], correctAnswer: 1, explanation: 'Evita caídas de servicio en upgrades del clúster.' },
      { id: 6, difficulty: 'senior', weight: 3, question: '¿Cómo restringir qué Pods pueden hablar con la base de datos dentro del clúster?', options: ['A nivel Ingress', 'Mediante `NetworkPolicy` restringiendo tráfico ingress por namespace/podSelector', 'En el Dockerfile', 'Con HPA'], correctAnswer: 1, explanation: 'Sin NetworkPolicy todos los Pods suelen verse entre sí.' },
      { id: 7, difficulty: 'mid', weight: 2, question: '¿Qué es un `StatefulSet` frente a un `Deployment`?', options: ['Idéntico', 'Proporciona identidad de red estable, orden de arranque y almacenamiento persistente por réplica', 'Solo ejecuta scripts', 'Solo frontend'], correctAnswer: 1, explanation: 'Pensado para bases de datos, Kafka o sistemas con estado.' },
      { id: 8, difficulty: 'junior', weight: 1, question: '¿Qué hace `kubectl rollout undo deployment/api`?', options: ['Borra pods', 'Revierte rápidamente el Deployment a la revisión estable anterior', 'Reinicia nodos', 'Escala a 0'], correctAnswer: 1, explanation: 'Mitiga regresiones en segundos.' },
    ],
  },
  go: {
    slug: 'go',
    name: 'Test de Nivel Go (Golang)',
    emoji: '🐹',
    description: 'Evalúa goroutines, channels, interfaces implícitas, context, slices y concurrencia idiomática en Go.',
    timeMinutes: 6,
    jobsSlug: 'go',
    salariesSlug: 'go',
    questions: [
      { id: 1, difficulty: 'junior', weight: 1, question: '¿Cómo implementa un tipo una interfaz en Go?', options: ['Con palabra `implements`', 'Implícitamente definiendo todos los métodos de la interfaz', 'Con herencia `extends`', 'Por XML'], correctAnswer: 1, explanation: 'Las interfaces en Go son estructurales e implícitas.' },
      { id: 2, difficulty: 'junior', weight: 1, question: '¿En qué orden se ejecutan múltiples sentencias `defer` en una función?', options: ['FIFO', 'LIFO (último en declararse, primero en ejecutarse al retornar)', 'Paralelo', 'Al azar'], correctAnswer: 1, explanation: 'Se apilan en LIFO garantizando cierre limpio de recursos.' },
      { id: 3, difficulty: 'mid', weight: 2, question: '¿Para qué sirve `context.Context` como primer parámetro de funciones I/O?', options: ['Formato logs', 'Propagar deadlines, cancelaciones y señales de corte entre goroutines/peticiones', 'Serializar JSON', 'Crear slices'], correctAnswer: 1, explanation: 'Evita fugas de goroutines si el cliente cierra la conexión.' },
      { id: 4, difficulty: 'mid', weight: 2, question: '¿Qué ocurre si haces `append` sobre un slice que excede su capacidad `cap`?', options: ['Panic en runtime', 'Se asigna un nuevo array subyacente de mayor capacidad y el slice original no comparte memoria', 'Se trunca', 'Bloquea goroutine'], correctAnswer: 1, explanation: 'Clave para evitar aliasing inesperado entre slices.' },
      { id: 5, difficulty: 'senior', weight: 3, question: '¿Qué pasa al enviar a un canal (`ch <- v`) sin receptor listo en un unbuffered channel?', options: ['Descarta el dato', 'La goroutine emisora se bloquea hasta que otra goroutine reciba (`<-ch`)', 'Lanza error', 'Guarda en disco'], correctAnswer: 1, explanation: 'Sincronización directa sin locks explícitos.' },
      { id: 6, difficulty: 'senior', weight: 3, question: '¿Cómo detectar race conditions reales durante los tests de Go?', options: ['Solo en producción', 'Ejecutando `go test -race ./...`', 'Con `gofmt`', 'Aumentando GOMAXPROCS'], correctAnswer: 1, explanation: 'El Race Detector instrumenta accesos concurrentes en runtime.' },
      { id: 7, difficulty: 'mid', weight: 2, question: '¿Por qué evitar escribir en un `map` desde múltiples goroutines sin protección?', options: ['Lento', 'Provoca fatal error `concurrent map writes` que tumba todo el proceso', 'Solo pierde claves', 'No compila'], correctAnswer: 1, explanation: 'Usa `sync.RWMutex` o `sync.Map` según el patrón de acceso.' },
      { id: 8, difficulty: 'junior', weight: 1, question: '¿Qué comando verifica errores en tiempo de ejecución vs `errors.Is(err, target)`?', options: ['String equality `err.Error() ==`', '`errors.Is` recorre la cadena envuelta con `%w` de forma segura', 'Switch tipo int', 'Reflect'], correctAnswer: 1, explanation: 'Soporta wrapping con `fmt.Errorf("...: %w", err)`.' },
    ],
  },
  csharp: {
    slug: 'csharp',
    name: 'Test de Nivel C# / .NET',
    emoji: '🔵',
    description: 'Evalúa async/await, LINQ deferred execution, ciclos de vida DI en ASP.NET Core y gestión de memoria .NET.',
    timeMinutes: 6,
    jobsSlug: 'csharp',
    salariesSlug: 'csharp',
    questions: [
      { id: 1, difficulty: 'junior', weight: 1, question: '¿Qué significa la ejecución diferida (`deferred execution`) en LINQ (`Where`, `Select`)?', options: ['Corre en otro servidor', 'La consulta no se ejecuta hasta iterar (`foreach`, `ToList()`, `FirstOrDefault()`)', 'Siempre es lenta', 'Solo en SQL'], correctAnswer: 1, explanation: 'Permite componer filtros antes de materializar resultados.' },
      { id: 2, difficulty: 'mid', weight: 2, question: 'En ASP.NET Core DI, ¿qué ocurre si inyectas un servicio `Scoped` (ej. `DbContext`) dentro de un `Singleton`?', options: ['Acelera BD', 'Captive dependency: lanza excepción de validación DI o corrompe concurrencia', 'Crea nuevo hilo', 'Nada'], correctAnswer: 1, explanation: 'Un Singleton vive toda la app mientras `DbContext` no es thread-safe.' },
      { id: 3, difficulty: 'junior', weight: 1, question: '¿Por qué usar `using` o `await using` con conexiones o streams (`IDisposable`)?', options: ['Sube velocidad', 'Garantiza liberación determinista de recursos no administrados incluso ante excepciones', 'Evita GC', 'Para logs'], correctAnswer: 1, explanation: 'Traduce a try/finally llamando `Dispose()`.' },
      { id: 4, difficulty: 'mid', weight: 2, question: '¿Diferencia entre `Task` / `ValueTask` en rutas de altísima frecuencia?', options: ['Igual objeto', '`ValueTask` evita alocar un objeto `Task` en el heap cuando el resultado suele estar disponible síncronamente', 'Solo en Unity', 'Es bloqueante'], correctAnswer: 1, explanation: 'Reduce presión al Garbage Collector en hot paths.' },
      { id: 5, difficulty: 'senior', weight: 3, question: '¿Por qué es peligroso llamar `.Result` o `.Wait()` sobre un `Task` en servidores?', options: ['No compila', 'Puede causar deadlocks o Thread Pool starvation bajo carga', 'Borra datos', 'Cierra socket'], correctAnswer: 1, explanation: 'Siempre usar async all the way down.' },
      { id: 6, difficulty: 'senior', weight: 3, question: '¿Qué aporta `AsNoTracking()` en Entity Framework Core?', options: ['Borra registros', 'Evita el seguimiento de cambios del DbContext reduciendo memoria y CPU en consultas de solo lectura', 'Desactiva índices', 'Cierra transacción'], correctAnswer: 1, explanation: 'Ideal para listados y endpoints GET.' },
      { id: 7, difficulty: 'mid', weight: 2, question: '¿Diferencia principal entre `IEnumerable<T>` y `IQueryable<T>` con EF Core?', options: ['Ninguna', '`IQueryable` construye Expression Trees traducidos a SQL; `IEnumerable` trae datos a memoria y filtra en C#', '`IEnumerable` solo strings', '`IQueryable` es síncrono'], correctAnswer: 1, explanation: 'Filtrar en `IQueryable` evita transferir tablas enteras por red.' },
      { id: 8, difficulty: 'junior', weight: 1, question: '¿Para qué sirve `CancellationToken` en endpoints ASP.NET Core?', options: ['Auth JWT', 'Cancelar queries y trabajo en servidor si el cliente aborta la petición HTTP', 'Validar CSRF', 'Logs'], correctAnswer: 1, explanation: 'Libera conexiones DB y CPU ante timeouts del cliente.' },
    ],
  },
};

function deterministicShuffleOptions(slug: string, q: QuizQuestion): QuizQuestion {
  const seedBase = `${slug}:${q.id}`;
  let hash = 2166136261;
  for (let i = 0; i < seedBase.length; i++) {
    hash ^= seedBase.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const indices = q.options.map((_, i) => i);
  let state = hash >>> 0;
  for (let i = indices.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    const tmp = indices[i];
    indices[i] = indices[j];
    indices[j] = tmp;
  }
  return {
    ...q,
    options: indices.map((origIdx) => q.options[origIdx]),
    correctAnswer: indices.indexOf(q.correctAnswer),
  };
}

export function getQuiz(slug: string): TechQuiz | undefined {
  const quiz = QUIZZES[slug];
  if (!quiz) return undefined;
  return {
    ...quiz,
    questions: quiz.questions.map((q) => deterministicShuffleOptions(slug, q)),
  };
}
