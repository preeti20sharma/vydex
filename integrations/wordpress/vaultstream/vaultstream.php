<?php
/**
 * Plugin Name:       Vaultstream Video
 * Plugin URI:        https://vaultstream.dev/wordpress
 * Description:       Embed protected Vaultstream videos with a shortcode or a block. Each page view gets a fresh one-time playback token (OTP) from your server, with the viewer's name and email as a watermark.
 * Version:           0.1.0
 * Requires at least: 6.3
 * Requires PHP:      8.1
 * Author:            Vaultstream
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       vaultstream
 * Domain Path:       /languages
 *
 * @package Vaultstream
 */

/*
 * This program is free software; you can redistribute it and/or modify it under the terms of the
 * GNU General Public License as published by the Free Software Foundation; either version 2 of the
 * License, or (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without
 * even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU
 * General Public License for more details.
 */

declare(strict_types=1);

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'VAULTSTREAM_VERSION', '0.1.0' );
define( 'VAULTSTREAM_FILE', __FILE__ );
define( 'VAULTSTREAM_DIR', __DIR__ );

// Brand constants follow the repository's brand.json; change them together when renaming.
define( 'VAULTSTREAM_BRAND', 'Vaultstream' );
define( 'VAULTSTREAM_DOMAIN', 'vaultstream.dev' );

require_once __DIR__ . '/includes/class-vaultstream-settings.php';
require_once __DIR__ . '/includes/class-vaultstream-api.php';
require_once __DIR__ . '/includes/class-vaultstream-embed.php';
require_once __DIR__ . '/includes/class-vaultstream-plugin.php';

Vaultstream_Plugin::boot();
