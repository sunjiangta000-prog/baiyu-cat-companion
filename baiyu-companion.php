<?php
/**
 * Plugin Name: 白屿 · 宠物伙伴
 * Description: 白屿小猫陪伴、回窝互动和控件避让。仅适配白屿主题前台；停用即可恢复主题原有宠物。
 * Version: 1.0.10
 * Author: 白屿
 * Requires at least: 6.0
 * Requires PHP: 7.4
 * License: GNU General Public License v2 or later
 * License URI: https://www.gnu.org/licenses/gpl-2.0.html
 */

defined('ABSPATH') || exit;

function baiyu_companion_supported() {
    return !is_admin() && !is_feed() && !is_embed()
        && !(defined('REST_REQUEST') && REST_REQUEST)
        && get_template() === 'baiyu-curated';
}

function baiyu_companion_assets() {
    if (!baiyu_companion_supported()) {
        return;
    }

    // Keep theme, collector, user centre and motion handles untouched.
    wp_dequeue_style('by-pet');
    wp_dequeue_script('by-pet');

    $base = plugin_dir_url(__FILE__) . 'assets/';
    $version = '1.0.10';
    $previous = array();
    foreach (array('pet', 'pet-actions', 'pet-life', 'site-adapter') as $name) {
        $handle = 'baiyu-companion-' . $name;
        wp_enqueue_style($handle, $base . $name . '.css', $previous, $version);
        $previous = array($handle);
    }

    $previous = array();
    foreach (array('site-adapter', 'pet-renderer', 'pet') as $name) {
        $handle = 'baiyu-companion-' . $name;
        wp_enqueue_script($handle, $base . $name . '.js', $previous, $version, true);
        $previous = array($handle);
    }
}
add_action('wp_enqueue_scripts', 'baiyu_companion_assets', 999);

function baiyu_companion_atlas_script_tag($tag, $handle) {
    if ($handle !== 'baiyu-companion-site-adapter' || !baiyu_companion_supported()
        || wp_parse_url(home_url('/'), PHP_URL_HOST) !== 'baiyuzhan.com') {
        return $tag;
    }

    // These lossless sheets were uploaded through the site's existing media
    // endpoint. Other installations keep the WebP files bundled in assets/.
    $atlases = array(
        'base' => 'https://baiyuzhan.com/wp-content/uploads/2026/10/kitten-sprites-v1-lossless-0a1fe90d.webp',
        'walk' => 'https://baiyuzhan.com/wp-content/uploads/2026/10/kitten-walk-v1-lossless-b03db5ee.webp',
        'actions' => 'https://baiyuzhan.com/wp-content/uploads/2026/10/kitten-actions-v2-lossless-f13b0b4b.webp',
        'life' => 'https://baiyuzhan.com/wp-content/uploads/2026/10/kitten-life-v1-lossless-8a7512c9.webp',
    );
    $attributes = '';
    foreach ($atlases as $name => $url) {
        $attributes .= ' data-atlas-' . $name . '="' . esc_url($url) . '"';
    }
    return preg_replace('/<script\b/i', '<script' . $attributes, $tag, 1);
}
add_filter('script_loader_tag', 'baiyu_companion_atlas_script_tag', 10, 2);

function baiyu_companion_remove_legacy_footer() {
    if (baiyu_companion_supported()) {
        wp_dequeue_script('by-pet');
    }
}
add_action('wp_footer', 'baiyu_companion_remove_legacy_footer', 0);
