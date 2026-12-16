
/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    return { beforeFiles: [
      {source:'/whatchimp-test-draft.pdf',destination:'/api/communications/whatchimp-demo/draft'},
      {source:'/whatchimp-test-rlv.pdf',destination:'/api/communications/whatchimp-demo/rlv'},
    ], afterFiles: [], fallback: [] };
  },
  distDir: process.env.NEXT_DIST_DIR || '.next',
  serverExternalPackages: ['@napi-rs/canvas', 'tesseract.js', 'tesseract.js-core', '@sparticuz/chromium', 'ffmpeg-static', 'ws'],
  outputFileTracingIncludes: {
    '/api/communications-worker': ['public/fonts/manrope/Manrope.ttf', 'node_modules/pdfjs-dist/legacy/build/pdf.mjs', 'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs', 'node_modules/pdfjs-dist/standard_fonts/**/*', 'node_modules/@napi-rs/canvas*/**/*', 'node_modules/tesseract.js/**/*', 'node_modules/tesseract.js-core/**/*', 'node_modules/@tesseract.js-data/ron/4.0.0_best_int/**/*'],
    '/*': [
      'node_modules/@sparticuz/chromium/bin/**/*',
      'node_modules/ffmpeg-static/**/*',
      'node_modules/pdfjs-dist/standard_fonts/**/*',
      'node_modules/pdfjs-dist/legacy/build/**/*',
    ],
  },
  turbopack: {
    root: __dirname,
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'via.placeholder.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'placehold.co',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'i.pravatar.cc',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'firebasestorage.googleapis.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'render.openstreetmap.org',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'maps.gstatic.com',
        pathname: '/**',
      },

      // Domenii reale OLX pentru imagini
      {
        protocol: 'https',
        hostname: 'ireland.apollo.olxcdn.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'frankfurt.apollo.olxcdn.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'apollo-ireland.akamaized.net',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'apollo.olxcdn.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'i.roamcdn.net',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'assets.imoradar24.ro',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 's3.publi24.ro',
        pathname: '/**',
      },
    ],
  },
};

module.exports = nextConfig;
