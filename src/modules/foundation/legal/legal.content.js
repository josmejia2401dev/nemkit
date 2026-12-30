'use strict';

const {
  LEGAL_DOCUMENT_TYPE,
  LEGAL_SLUG,
  LEGAL_VERSION,
  LEGAL_CONTACT_EMAIL,
} = require('./legal.constants');

/**
 * Fuente única de verdad de los textos legales de NemKit.
 *
 * Estructura pensada para renderizarse en cualquier cliente (web, móvil, PDF):
 * secciones ordenadas que se pintan en el orden `paragraphs` → `bullets` →
 * `paragraphsAfter`. Al modificar el texto se debe actualizar `version` y
 * `updatedAt`: el registro valida la versión aceptada.
 */
const TERMS_DOCUMENT = {
  slug: LEGAL_SLUG.TERMS,
  type: LEGAL_DOCUMENT_TYPE.TERMS,
  title: 'Términos y Condiciones de Uso de NemKit',
  version: LEGAL_VERSION,
  updatedAt: LEGAL_VERSION,
  summary:
    'Reglas de uso de la plataforma NemKit y de sus módulos (Inventario, Restaurante y Notificaciones): aceptación, disponibilidad, responsabilidades, propiedad intelectual y modificaciones.',
  notice:
    'NemKit puede actualizar, modificar o reemplazar estos Términos y Condiciones en cualquier momento y sin previo aviso. La versión vigente es la publicada en la plataforma, con su fecha de actualización. El uso continuado del servicio después de una modificación implica su aceptación. Si no estás de acuerdo con la versión vigente, debes dejar de usar la plataforma.',
  sections: [
    {
      id: 'aceptacion',
      title: '1. Aceptación',
      paragraphs: [
        'Bienvenido a NemKit. Estos Términos y Condiciones regulan el acceso y uso de la plataforma NemKit y de cualquiera de sus módulos, funcionalidades, productos o servicios asociados, incluyendo, sin limitarse a, NemKit Inventario, NemKit Restaurante, NemKit Notificaciones y los sitios web relacionados.',
        'Al registrarte, marcar la casilla de aceptación, acceder, navegar o utilizar la plataforma, declaras que has leído y entiendes estos Términos y Condiciones y que los aceptas de forma libre, previa y expresa.',
        'Para usar NemKit debes ser mayor de edad y tener capacidad legal para contratar. Si usas la plataforma en nombre de una persona jurídica, declaras contar con la autorización suficiente para obligarla.',
        'Si no estás de acuerdo con alguna de las disposiciones aquí establecidas, deberás abstenerte de registrarte y de utilizar los servicios ofrecidos por NemKit.',
      ],
    },
    {
      id: 'naturaleza-del-servicio',
      title: '2. Naturaleza del servicio',
      paragraphs: [
        'NemKit es una plataforma tecnológica desarrollada para facilitar la gestión de información, inventarios, operaciones comerciales, pedidos, comunicaciones y procesos administrativos mediante herramientas digitales.',
        'La plataforma puede encontrarse en etapas de diseño, desarrollo, validación, pruebas, implementación o mejora continua, y evoluciona de forma permanente. Por tal motivo, el usuario acepta que:',
      ],
      bullets: [
        'Algunas funcionalidades pueden contener errores, limitaciones o cambios de comportamiento.',
        'Determinadas características pueden ser modificadas, suspendidas o eliminadas.',
        'Nuevos módulos, integraciones o servicios podrán ser agregados en cualquier momento.',
        'Las versiones, interfaces y flujos pueden evolucionar sin previo aviso.',
      ],
    },
    {
      id: 'cuenta-y-seguridad',
      title: '3. Registro y seguridad de la cuenta',
      paragraphs: [
        'El registro crea una cuenta personal e intransferible. El usuario se compromete a mantener la confidencialidad de sus credenciales y a no compartirlas con terceros.',
      ],
      bullets: [
        'Suministrar información veraz, completa y actualizada, y mantenerla al día.',
        'Custodiar la contraseña y los códigos de verificación de acceso.',
        `Notificar de inmediato a ${LEGAL_CONTACT_EMAIL} cualquier uso no autorizado o sospecha de compromiso de la cuenta.`,
        'No crear cuentas múltiples para eludir límites, sanciones o controles de seguridad.',
        'Atender las verificaciones razonables que NemKit solicite para proteger la cuenta.',
      ],
    },
    {
      id: 'disponibilidad',
      title: '4. Disponibilidad y continuidad del servicio',
      paragraphs: [
        'NemKit realiza esfuerzos razonables para mantener disponible la plataforma. Sin embargo, el usuario reconoce que no existe garantía de disponibilidad permanente, ininterrumpida ni libre de errores. Por lo tanto:',
      ],
      bullets: [
        'El servicio puede presentar interrupciones.',
        'Pueden existir fallas técnicas y errores de software.',
        'Pueden realizarse mantenimientos programados o de emergencia.',
        'La plataforma puede ser suspendida parcial o totalmente.',
        'El servicio depende de proveedores de infraestructura, red y comunicaciones ajenos a NemKit.',
      ],
    },
    {
      id: 'continuidad-y-cierre',
      title: '5. Continuidad y cierre del servicio',
      paragraphs: [
        'NemKit puede finalizar, suspender o descontinuar definitivamente cualquiera de sus servicios, módulos o la totalidad del proyecto en cualquier momento y por cualquier motivo.',
        'En caso de cierre, suspensión o descontinuación del servicio, NemKit no estará obligado a proporcionar compensaciones económicas, indemnizaciones o reembolsos, salvo que una norma imperativa disponga lo contrario.',
        'Se recomienda a todos los usuarios mantener copias de seguridad propias de su información relevante.',
      ],
    },
    {
      id: 'responsabilidad-del-usuario',
      title: '6. Responsabilidad del usuario',
      paragraphs: [
        'El usuario es el único responsable de:',
      ],
      bullets: [
        'La información que registra y los datos que almacena.',
        'Los productos, precios, existencias y operaciones que administra.',
        'Las decisiones comerciales, administrativas, contables, financieras o legales que toma.',
        'El cumplimiento de sus obligaciones tributarias, regulatorias y laborales.',
        'Conservar sus propios respaldos de la información relevante.',
      ],
    },
    {
      id: 'uso-adecuado',
      title: '7. Uso adecuado de la plataforma',
      paragraphs: [
        'El usuario se compromete a utilizar NemKit de manera lícita, responsable y conforme a la legislación aplicable. Está estrictamente prohibido utilizar la plataforma para:',
      ],
      bullets: [
        'Actividades ilegales, fraudes o estafas.',
        'Lavado de activos o financiación del terrorismo.',
        'Falsificación documental o suplantación de identidad.',
        'Distribución de software malicioso o contenido dañino.',
        'Acceso no autorizado a sistemas, cuentas o datos de terceros.',
        'Vulneración de derechos de propiedad intelectual o de datos personales de terceros.',
        'Envío de comunicaciones no solicitadas (spam), extracción masiva de datos (scraping) o sobrecarga deliberada del servicio.',
        'Evasión de límites, controles de seguridad o medidas de protección de la plataforma.',
        'Cualquier actividad contraria a la legislación colombiana o internacional aplicable.',
      ],
    },
    {
      id: 'exclusion-de-responsabilidad',
      title: '8. Exclusión de responsabilidad por uso indebido',
      paragraphs: [
        'NemKit es un producto tecnológico de carácter público y educativo. La plataforma no promueve, facilita ni respalda actividades ilegales, fraudulentas o contrarias a la ley. En consecuencia, NemKit, sus propietarios, desarrolladores, administradores, colaboradores o proveedores no serán responsables por:',
      ],
      bullets: [
        'Actuaciones ilícitas realizadas por los usuarios.',
        'Consecuencias derivadas del mal uso de la plataforma.',
        'Sanciones administrativas, civiles o penales impuestas a los usuarios.',
        'Daños ocasionados a terceros por acciones de los usuarios.',
        'Información falsa o fraudulenta registrada dentro del sistema.',
        'Lucro cesante, pérdida de datos o daños indirectos derivados del uso o de la imposibilidad de uso del servicio.',
      ],
    },
    {
      id: 'exactitud-de-la-informacion',
      title: '9. Exactitud de la información y ausencia de asesoría',
      paragraphs: [
        'NemKit no valida ni garantiza la veracidad de la información registrada, la legalidad de los productos administrados, la exactitud de los reportes generados ni el cumplimiento tributario o regulatorio del usuario.',
        'La información almacenada es responsabilidad exclusiva del usuario que la registra. Los reportes, cálculos y proyecciones son herramientas de apoyo y no constituyen asesoría contable, tributaria, financiera o legal.',
      ],
    },
    {
      id: 'facturacion-electronica',
      title: '10. Facturación y comprobantes',
      paragraphs: [
        'NemKit no emite facturas electrónicas ni actúa como proveedor tecnológico de facturación electrónica. Los comprobantes de venta, recibos y reportes que genera la plataforma son documentos internos de control y soporte de la operación, y no sustituyen la factura electrónica de venta ni ningún otro documento exigido por la autoridad tributaria.',
        'El usuario es el único responsable de emitir, validar y conservar las facturas electrónicas y los demás documentos tributarios que correspondan a sus operaciones, así como de cumplir sus obligaciones de facturación, contabilidad y reporte ante la DIAN y cualquier otra autoridad competente. Si el usuario requiere factura electrónica, debe gestionarla por su cuenta con un proveedor autorizado o con los medios que la ley exija, de forma independiente a NemKit.',
        'NemKit no asume responsabilidad por sanciones, requerimientos, rechazos o perjuicios derivados de la falta de facturación electrónica o del incumplimiento de las obligaciones tributarias del usuario.',
      ],
    },
    {
      id: 'seguridad',
      title: '11. Seguridad',
      paragraphs: [
        'NemKit implementa medidas razonables de seguridad, técnicas y organizacionales, para proteger la información almacenada. Sin embargo, ningún sistema informático es completamente seguro. Por lo tanto, NemKit no garantiza la ausencia absoluta de:',
      ],
      bullets: [
        'Ataques informáticos.',
        'Accesos no autorizados.',
        'Pérdida de información.',
        'Interrupciones externas.',
        'Fallas de infraestructura.',
        'Eventos fuera de control razonable.',
      ],
    },
    {
      id: 'propiedad-intelectual',
      title: '12. Propiedad intelectual',
      paragraphs: [
        'Todos los elementos que conforman NemKit, incluyendo código fuente, logotipos, marca, diseño, interfaces, documentación y contenido propio, son propiedad de sus respectivos titulares y se encuentran protegidos por las normas de propiedad intelectual aplicables.',
        'Se otorga al usuario una licencia limitada, revocable, no exclusiva e intransferible para usar la plataforma conforme a estos Términos. La licencia no transfiere la titularidad de los derechos.',
      ],
      bullets: [
        'No se permite copiar, modificar, distribuir, vender, sublicenciar, descompilar ni crear obras derivadas sin autorización previa y escrita.',
        'El contenido que el usuario carga sigue siendo de su propiedad; el usuario autoriza a NemKit a alojarlo y procesarlo únicamente para prestar el servicio.',
        'Las sugerencias y comentarios enviados a NemKit podrán usarse para mejorar el producto, sin obligación de compensación.',
      ],
    },
    {
      id: 'datos-personales',
      title: '13. Datos personales',
      paragraphs: [
        'El tratamiento de datos personales se rige por la Política de Tratamiento de Datos Personales de NemKit, que forma parte integral de estos Términos y Condiciones.',
        'La aceptación de los Términos y de la Política es obligatoria para crear una cuenta. Las comunicaciones comerciales son opcionales y se autorizan de forma separada e independiente.',
      ],
    },
    {
      id: 'modificaciones',
      title: '14. Modificaciones de los Términos',
      paragraphs: [
        'NemKit podrá actualizar, modificar o reemplazar estos Términos y Condiciones en cualquier momento, total o parcialmente, sin previo aviso.',
        'La versión publicada en la plataforma, con su fecha de actualización y número de versión, será considerada la versión vigente y reemplaza cualquier versión anterior.',
        'Cuando los cambios sean sustanciales, NemKit procurará informarlo por medios razonables, como un aviso en la plataforma o un correo electrónico a la dirección registrada. El uso continuado del servicio después de la publicación implica la aceptación de la nueva versión; si el usuario no está de acuerdo, deberá dejar de usar la plataforma.',
      ],
    },
    {
      id: 'terminacion',
      title: '15. Terminación y suspensión de cuentas',
      paragraphs: [
        'NemKit podrá suspender o cancelar cuentas, total o parcialmente, cuando detecte actividades sospechosas, incumplimiento de estos Términos, comportamientos fraudulentos o riesgos para la seguridad de la plataforma.',
        'Lo anterior podrá realizarse sin previo aviso cuando sea necesario para proteger la integridad del sistema, de otros usuarios o de terceros.',
        'El usuario puede solicitar la eliminación de su cuenta a través del canal de contacto, sin perjuicio de las obligaciones legales de conservación de información.',
      ],
    },
    {
      id: 'legislacion-aplicable',
      title: '16. Legislación aplicable',
      paragraphs: [
        'Los presentes Términos y Condiciones se regirán e interpretarán de conformidad con las leyes de la República de Colombia.',
        'Cualquier controversia relacionada con el acceso o uso de NemKit estará sometida a la jurisdicción de las autoridades competentes de Colombia, sin perjuicio de los mecanismos de solución directa y de los derechos que la ley reconozca al consumidor.',
      ],
    },
    {
      id: 'contacto',
      title: '17. Contacto',
      paragraphs: [
        `Para consultas relacionadas con estos Términos y Condiciones puedes escribir a ${LEGAL_CONTACT_EMAIL} o usar el canal de contacto oficial que NemKit disponga en cada momento.`,
      ],
    },
  ],
};

const PRIVACY_DOCUMENT = {
  slug: LEGAL_SLUG.PRIVACY,
  type: LEGAL_DOCUMENT_TYPE.PRIVACY,
  title: 'Política de Tratamiento de Datos Personales de NemKit',
  version: LEGAL_VERSION,
  updatedAt: LEGAL_VERSION,
  summary:
    'Cómo NemKit recopila, usa, almacena y protege los datos personales de sus usuarios, las finalidades del tratamiento, los derechos del titular y los canales para ejercerlos.',
  notice:
    'NemKit puede actualizar esta Política de Tratamiento de Datos Personales en cualquier momento. La versión publicada en la plataforma, con su fecha de actualización, es la versión vigente. Los cambios sustanciales se informarán por medios razonables.',
  sections: [
    {
      id: 'introduccion',
      title: '1. Introducción y alcance',
      paragraphs: [
        'La presente Política de Tratamiento de Datos Personales describe la forma en que NemKit recopila, utiliza, almacena, protege y trata los datos personales de sus usuarios.',
        'Esta política se aplica a NemKit Inventario, NemKit Restaurante, NemKit Notificaciones, los sitios web asociados, las aplicaciones móviles y los servicios relacionados con la plataforma.',
        'Al registrarte y aceptar esta política autorizas el tratamiento de tus datos personales en los términos aquí descritos. La autorización para comunicaciones comerciales es independiente y opcional.',
      ],
    },
    {
      id: 'responsable',
      title: '2. Responsable del tratamiento',
      paragraphs: [
        'NemKit actúa como responsable del tratamiento de los datos personales suministrados por los usuarios dentro de la plataforma.',
        `Las solicitudes relacionadas con protección de datos podrán realizarse a través de ${LEGAL_CONTACT_EMAIL}, que es el canal oficial de atención para consultas, reclamos y ejercicio de derechos.`,
      ],
    },
    {
      id: 'marco-normativo',
      title: '3. Marco normativo',
      paragraphs: [
        'El tratamiento de datos personales realizado por NemKit se efectúa conforme a la legislación colombiana vigente, incluyendo:',
      ],
      bullets: [
        'Ley 1581 de 2012, por la cual se dictan disposiciones generales para la protección de datos personales.',
        'Decreto 1377 de 2013, que reglamenta parcialmente la Ley 1581 de 2012.',
        'Decreto 1074 de 2015, Decreto Único Reglamentario del Sector Comercio, Industria y Turismo.',
        'Ley 1266 de 2008, cuando resulte aplicable al tratamiento de información financiera, crediticia, comercial o de servicios.',
        'Las instrucciones y circulares de la Superintendencia de Industria y Comercio (SIC).',
        'Demás normas que las modifiquen, sustituyan o complementen.',
      ],
    },
    {
      id: 'datos-recopilados',
      title: '4. Datos que podemos recopilar',
      paragraphs: [
        'Dependiendo del uso de la plataforma, podremos recopilar las siguientes categorías de datos:',
      ],
      bullets: [
        'Datos de identificación y contacto: nombre y apellidos, correo electrónico, número telefónico, nombre comercial o empresarial.',
        'Datos de la cuenta: credenciales de acceso (almacenadas de forma cifrada), roles, plan y configuración.',
        'Datos técnicos: dirección IP, tipo de dispositivo, sistema operativo, navegador utilizado, identificadores de sesión y registros de acceso.',
        'Datos de ubicación aproximada: país, región, zona horaria e idioma detectados o seleccionados en el navegador durante el registro o la autenticación, usados para controles de seguridad, prevención de fraude y analítica agregada.',
        'Datos operativos: inventarios, productos, precios, pedidos, configuraciones e información cargada voluntariamente por el usuario.',
        'Datos de uso: funcionalidades utilizadas, errores y métricas agregadas para mejorar el servicio.',
      ],
    },
    {
      id: 'finalidades',
      title: '5. Finalidades del tratamiento',
      paragraphs: [
        'Los datos personales podrán ser utilizados para las siguientes finalidades necesarias para la prestación del servicio:',
      ],
      bullets: [
        'Crear y administrar cuentas de usuario y verificar su identidad.',
        'Permitir el funcionamiento de la plataforma y de sus módulos.',
        'Brindar soporte técnico y atender consultas o reclamos.',
        'Mejorar funcionalidades y desarrollar nuevas características.',
        'Generar análisis estadísticos y métricas agregadas.',
        'Detectar y prevenir actividades fraudulentas o abusos.',
        'Cumplir obligaciones legales y requerimientos de autoridades competentes.',
        'Gestionar incidentes de seguridad y auditar accesos.',
        'Comunicar cambios sustanciales en los Términos o en esta Política.',
      ],
    },
    {
      id: 'autorizacion',
      title: '6. Autorización y prueba del consentimiento',
      paragraphs: [
        'Al crear una cuenta, el usuario acepta de forma previa, expresa e informada los Términos y Condiciones y esta Política mediante una casilla obligatoria e independiente de cualquier otra autorización.',
        'NemKit conserva evidencia de la aceptación: versión del documento aceptado, fecha y hora, dirección IP y agente de usuario del dispositivo. Esa evidencia permite demostrar cuándo y bajo qué condiciones se otorgó la autorización.',
        'El usuario puede consultar y actualizar sus autorizaciones desde su cuenta o solicitarlo por el canal de contacto.',
      ],
    },
    {
      id: 'comunicaciones-promocionales',
      title: '7. Comunicaciones comerciales (autorización opcional)',
      paragraphs: [
        'De forma separada e independiente de la aceptación de los Términos y de esta Política, el usuario puede autorizar a NemKit para utilizar sus datos de contacto con el fin de enviar:',
      ],
      bullets: [
        'Promociones, descuentos y beneficios.',
        'Novedades, noticias sobre el producto e invitaciones a pruebas beta.',
        'Información sobre nuevas funcionalidades y comunicaciones comerciales relacionadas con los servicios de NemKit.',
      ],
      paragraphsAfter: [
        'Esta autorización es opcional: negarla o revocarla no impide crear la cuenta ni usar la plataforma. El usuario podrá revocarla en cualquier momento desde su cuenta, mediante el enlace de baja de cada comunicación o escribiendo al canal de contacto.',
      ],
    },
    {
      id: 'datos-sensibles-y-menores',
      title: '8. Datos sensibles y menores de edad',
      paragraphs: [
        'NemKit no solicita ni requiere datos sensibles (por ejemplo, datos de salud, biométricos, de origen racial o étnico, opiniones políticas, convicciones religiosas o datos de menores de edad) para prestar sus servicios. El usuario debe abstenerse de cargarlos en la plataforma.',
        'El servicio está dirigido a personas mayores de edad con capacidad legal. NemKit no recopila conscientemente datos de menores. Si se detecta su registro, la cuenta podrá ser suspendida y los datos tratados conforme a la ley.',
        'Si el usuario carga datos de terceros (por ejemplo, de sus empleados o clientes), declara contar con la autorización o base legal necesaria y asume la responsabilidad frente a esos titulares.',
      ],
    },
    {
      id: 'comparticion',
      title: '9. Compartición de información y encargados',
      paragraphs: [
        'NemKit podrá utilizar proveedores tecnológicos que actúan como encargados del tratamiento para la prestación de sus servicios, incluyendo alojamiento, bases de datos, analítica, monitoreo, correo electrónico y seguridad informática.',
        'Los proveedores únicamente podrán acceder a la información necesaria para la prestación de sus servicios, bajo obligaciones de confidencialidad y seguridad. NemKit no vende datos personales a terceros.',
        'NemKit podrá revelar información cuando exista una obligación legal, un requerimiento de autoridad competente o una orden judicial.',
      ],
    },
    {
      id: 'transferencia-internacional',
      title: '10. Transferencia y almacenamiento internacional',
      paragraphs: [
        'Algunos proveedores tecnológicos utilizados por NemKit podrán almacenar o procesar datos fuera de Colombia. En esos casos NemKit adopta medidas razonables para que el tratamiento mantenga niveles adecuados de protección.',
        'Al utilizar la plataforma, el usuario autoriza dicho tratamiento cuando sea necesario para la correcta prestación de los servicios y conforme a la normativa aplicable sobre transferencia internacional de datos.',
      ],
    },
    {
      id: 'conservacion',
      title: '11. Conservación de la información',
      paragraphs: ['Los datos podrán conservarse mientras:'],
      bullets: [
        'Exista una relación activa con el usuario.',
        'Sea necesario para la prestación de los servicios.',
        'Existan obligaciones legales, contables o contractuales pendientes.',
        'Se requiera para fines de seguridad, auditoría o atención de controversias.',
      ],
      paragraphsAfter: [
        'Cuando los datos dejen de ser necesarios y no exista obligación legal de conservarlos, se eliminarán o anonimizarán de forma segura.',
      ],
    },
    {
      id: 'seguridad',
      title: '12. Seguridad de la información',
      paragraphs: [
        'NemKit adopta medidas técnicas y organizacionales razonables para proteger la información de sus usuarios, incluyendo control de acceso, cifrado de credenciales, registros de auditoría y monitoreo de seguridad.',
        'Sin embargo, el usuario reconoce que ningún sistema tecnológico puede garantizar seguridad absoluta frente a ataques cibernéticos, accesos no autorizados, fallos de infraestructura, pérdida accidental de información o eventos de fuerza mayor.',
      ],
    },
    {
      id: 'derechos-del-titular',
      title: '13. Derechos del titular',
      paragraphs: [
        'De conformidad con la legislación colombiana, el titular de los datos podrá:',
      ],
      bullets: [
        'Conocer, actualizar y rectificar sus datos personales.',
        'Solicitar prueba de la autorización otorgada.',
        'Ser informado sobre el uso que se ha dado a sus datos.',
        'Presentar quejas ante la Superintendencia de Industria y Comercio (SIC) por infracciones a la normativa de protección de datos.',
        'Revocar la autorización y solicitar la supresión de sus datos cuando proceda.',
        'Acceder de forma gratuita a sus datos personales.',
      ],
      paragraphsAfter: [
        `Para ejercer estos derechos puedes escribir a ${LEGAL_CONTACT_EMAIL} indicando tu nombre, documento de identificación, la solicitud concreta y los datos que permitan atenderla. Las consultas se atienden dentro de los quince (15) días hábiles siguientes y los reclamos dentro de los quince (15) días hábiles siguientes, con posibilidad de prórroga de ocho (8) días hábiles cuando la ley lo permita.`,
        'Si la solicitud se presenta de forma incompleta, se pedirá su subsanación dentro de los cinco (5) días siguientes. El titular también puede acudir a la SIC una vez agotado el trámite de consulta o reclamo ante NemKit.',
      ],
    },
    {
      id: 'cookies',
      title: '14. Cookies y tecnologías similares',
      paragraphs: [
        'La plataforma puede usar cookies, almacenamiento local y tecnologías similares estrictamente necesarias para mantener la sesión, recordar preferencias y proteger la seguridad del servicio.',
        'Cuando se incorporen herramientas de analítica o publicidad, se informará en la plataforma y se solicitará la autorización que corresponda. El usuario puede limitar o eliminar las cookies desde la configuración de su navegador, aunque algunas funcionalidades podrían dejar de operar correctamente.',
      ],
    },
    {
      id: 'modificaciones',
      title: '15. Modificaciones de la Política',
      paragraphs: [
        'NemKit podrá actualizar esta Política de Tratamiento de Datos Personales en cualquier momento, total o parcialmente.',
        'La versión publicada en la plataforma, con su fecha de actualización y número de versión, será considerada la versión vigente. Cuando los cambios sean sustanciales, NemKit procurará informarlo por medios razonables y, si la ley lo exige, solicitará una nueva autorización.',
      ],
    },
    {
      id: 'contacto',
      title: '16. Contacto',
      paragraphs: [
        `Para consultas, solicitudes, actualizaciones, correcciones, revocatorias o eliminación de datos personales puedes escribir a ${LEGAL_CONTACT_EMAIL} o usar el canal oficial que NemKit disponga para tal fin.`,
      ],
    },
  ],
};

const LEGAL_DOCUMENTS = Object.freeze([TERMS_DOCUMENT, PRIVACY_DOCUMENT]);

module.exports = { LEGAL_DOCUMENTS, TERMS_DOCUMENT, PRIVACY_DOCUMENT };
