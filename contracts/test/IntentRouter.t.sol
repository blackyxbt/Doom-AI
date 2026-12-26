// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {IntentRouter} from "../src/IntentRouter.sol";
import {MockERC20, MockUniversalRouter, NoReturnToken, ReentrantToken} from "./mocks/Mocks.sol";

contract IntentRouterTest is Test {
    address constant ETH = address(0);
    address constant MSG_SENDER = address(1);

    IntentRouter router;
    MockUniversalRouter ur;
    MockERC20 usdg;
    MockERC20 token;

    address user = makeAddr("user");
    address friend = makeAddr("friend");

    event RoutedSwap(
        address indexed sender,
        address indexed recipient,
        address indexed tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 amountOut
    );

    function setUp() public {
        ur = new MockUniversalRouter();
        router = new IntentRouter(address(ur));
        usdg = new MockERC20("USDG");
        token = new MockERC20("TKN");
        vm.deal(user, 100 ether);
        vm.deal(address(ur), 100 ether);
    }

    // ---- helpers -------------------------------------------------------------------------------

    function _inputs(address tokenIn, uint256 spend, address tokenOut, uint256 pay, address payTo, uint256 refund)
        internal
        pure
        returns (bytes[] memory inputs)
    {
        inputs = new bytes[](1);
        inputs[0] = abi.encode(tokenIn, spend, tokenOut, pay, payTo, refund);
    }

    function _swap(address tokenIn, uint256 amountIn, address tokenOut, uint256 minOut, address to)
        internal
        pure
        returns (IntentRouter.Swap memory)
    {
        return IntentRouter.Swap(tokenIn, amountIn, tokenOut, minOut, to);
    }

    function _assertEmpty() internal view {
        assertEq(address(router).balance, 0, "router holds ETH");
        assertEq(usdg.balanceOf(address(router)), 0, "router holds USDG");
        assertEq(token.balanceOf(address(router)), 0, "router holds TKN");
    }

    // ---- happy paths ---------------------------------------------------------------------------

    function test_constructor_rejectsEOA() public {
        vm.expectRevert(IntentRouter.InvalidRouter.selector);
        new IntentRouter(makeAddr("eoa"));
    }

    function test_ethIn_outputPaidToRecipientDirectly() public {
        bytes[] memory inputs = _inputs(ETH, 1 ether, address(token), 5e18, user, 0);
        vm.expectEmit(address(router));
        emit RoutedSwap(user, user, ETH, address(token), 1 ether, 5e18);
        vm.prank(user);
        uint256 out = router.execute{value: 1 ether}(_swap(ETH, 1 ether, address(token), 5e18, user), hex"0b00", inputs, block.timestamp);

        assertEq(out, 5e18);
        assertEq(token.balanceOf(user), 5e18);
        assertEq(user.balance, 99 ether);
        assertEq(ur.lastCommands(), hex"0b00", "commands forwarded unchanged");
        _assertEmpty();
    }

    function test_ethIn_outputToMsgSender_isForwarded() public {
        bytes[] memory inputs = _inputs(ETH, 1 ether, address(token), 5e18, MSG_SENDER, 0);
        vm.prank(user);
        router.execute{value: 1 ether}(_swap(ETH, 1 ether, address(token), 5e18, user), "", inputs, block.timestamp);
        assertEq(token.balanceOf(user), 5e18);
        _assertEmpty();
    }

    function test_tokenIn_pullsExactAmountAndPaysRouter() public {
        usdg.mint(user, 500e6);
        vm.startPrank(user);
        usdg.approve(address(router), 200e6);
        router.execute(_swap(address(usdg), 200e6, address(token), 1e18, user), "", _inputs(address(usdg), 200e6, address(token), 1e18, MSG_SENDER, 0), block.timestamp);
        vm.stopPrank();

        assertEq(usdg.balanceOf(user), 300e6);
        assertEq(usdg.balanceOf(address(ur)), 200e6, "router paid before execute");
        assertEq(usdg.allowance(user, address(router)), 0, "exact approval consumed");
        assertEq(token.balanceOf(user), 1e18);
        _assertEmpty();
    }

    function test_tokenIn_ethOut_unwrappedToMsgSender() public {
        usdg.mint(user, 100e6);
        vm.startPrank(user);
        usdg.approve(address(router), 100e6);
        uint256 out = router.execute(_swap(address(usdg), 100e6, ETH, 0.03 ether, user), "", _inputs(address(usdg), 100e6, ETH, 0.03 ether, MSG_SENDER, 0), block.timestamp);
        vm.stopPrank();
        assertEq(out, 0.03 ether);
        assertEq(user.balance, 100.03 ether);
        _assertEmpty();
    }

    function test_differentRecipient() public {
        vm.prank(user);
        router.execute{value: 1 ether}(_swap(ETH, 1 ether, address(token), 1, friend), "", _inputs(ETH, 1 ether, address(token), 7e18, MSG_SENDER, 0), block.timestamp);
        assertEq(token.balanceOf(friend), 7e18);
        assertEq(token.balanceOf(user), 0);
    }

    function test_refundsUnspentEthToSender() public {
        vm.prank(user);
        router.execute{value: 1 ether}(_swap(ETH, 1 ether, address(token), 1, user), "", _inputs(ETH, 0.6 ether, address(token), 3e18, user, 0.4 ether), block.timestamp);
        assertEq(user.balance, 99.4 ether, "0.4 ETH refunded");
        _assertEmpty();
    }

    function test_refundsUnspentTokenToSender() public {
        usdg.mint(user, 100e6);
        vm.startPrank(user);
        usdg.approve(address(router), 100e6);
        router.execute(_swap(address(usdg), 100e6, address(token), 1, user), "", _inputs(address(usdg), 70e6, address(token), 1e18, user, 30e6), block.timestamp);
        vm.stopPrank();
        assertEq(usdg.balanceOf(user), 30e6);
        _assertEmpty();
    }

    function test_noReturnToken_supported() public {
        NoReturnToken usdt = new NoReturnToken();
        usdt.mint(user, 50e6);
        vm.startPrank(user);
        usdt.approve(address(router), 50e6);
        router.execute(_swap(address(usdt), 50e6, address(token), 1, user), "", _inputs(address(token), 0, address(token), 2e18, user, 0), block.timestamp);
        vm.stopPrank();
        assertEq(usdt.balanceOf(address(ur)), 50e6);
        assertEq(token.balanceOf(user), 2e18);
    }

    // ---- guarantees ----------------------------------------------------------------------------

    function test_revert_insufficientOutput_rollsBackEverything() public {
        usdg.mint(user, 100e6);
        vm.startPrank(user);
        usdg.approve(address(router), 100e6);
        vm.expectRevert(abi.encodeWithSelector(IntentRouter.InsufficientOutput.selector, 9e17, 1e18));
        router.execute(_swap(address(usdg), 100e6, address(token), 1e18, user), "", _inputs(address(usdg), 100e6, address(token), 9e17, user, 0), block.timestamp);
        vm.stopPrank();
        assertEq(usdg.balanceOf(user), 100e6, "input untouched after revert");
    }

    function test_revert_outputSentElsewhere() public {
        // Calldata that pays a third party instead of the declared recipient fails the min-out check.
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(IntentRouter.InsufficientOutput.selector, 0, 1));
        router.execute{value: 1 ether}(_swap(ETH, 1 ether, address(token), 1, user), "", _inputs(ETH, 1 ether, address(token), 5e18, friend, 0), block.timestamp);
    }

    function test_revert_wrongValue() public {
        vm.startPrank(user);
        vm.expectRevert(IntentRouter.WrongValue.selector);
        router.execute{value: 0.5 ether}(_swap(ETH, 1 ether, address(token), 0, user), "", _inputs(ETH, 1, address(token), 1, user, 0), block.timestamp);
        vm.expectRevert(IntentRouter.WrongValue.selector);
        router.execute{value: 1}(_swap(address(usdg), 1, address(token), 0, user), "", _inputs(ETH, 1, address(token), 1, user, 0), block.timestamp);
        vm.stopPrank();
    }

    function test_revert_badParams() public {
        bytes[] memory inputs = _inputs(ETH, 1, address(token), 1, user, 0);
        vm.startPrank(user);
        vm.expectRevert(IntentRouter.InvalidRecipient.selector);
        router.execute{value: 1}(_swap(ETH, 1, address(token), 0, address(0)), "", inputs, block.timestamp);
        vm.expectRevert(IntentRouter.InvalidRecipient.selector);
        router.execute{value: 1}(_swap(ETH, 1, address(token), 0, address(router)), "", inputs, block.timestamp);
        vm.expectRevert(IntentRouter.InvalidRecipient.selector);
        router.execute{value: 1}(_swap(ETH, 1, address(token), 0, address(ur)), "", inputs, block.timestamp);
        vm.expectRevert(IntentRouter.SameToken.selector);
        router.execute{value: 1}(_swap(ETH, 1, ETH, 0, user), "", inputs, block.timestamp);
        vm.expectRevert(IntentRouter.ZeroAmount.selector);
        router.execute(_swap(ETH, 0, address(token), 0, user), "", inputs, block.timestamp);
        vm.stopPrank();
    }

    function test_revert_deadlineIsForwarded() public {
        vm.warp(1000);
        vm.prank(user);
        vm.expectRevert(bytes("TransactionDeadlinePassed"));
        router.execute{value: 1}(_swap(ETH, 1, address(token), 0, user), "", _inputs(ETH, 1, address(token), 1, user, 0), 999);
    }

    function test_revert_directEthDeposit() public {
        vm.prank(user);
        (bool ok, bytes memory ret) = address(router).call{value: 1 ether}("");
        assertFalse(ok);
        assertEq(bytes4(ret), IntentRouter.UnexpectedNative.selector);
    }

    function test_revert_reentrancy() public {
        ReentrantToken evil = new ReentrantToken();
        evil.setTarget(address(router));
        evil.mint(user, 10);
        vm.startPrank(user);
        evil.approve(address(router), 10);
        vm.expectRevert(IntentRouter.TransferFailed.selector); // inner Reentrancy bubbles up as a failed transferFrom
        router.execute(_swap(address(evil), 10, address(token), 0, user), "", _inputs(address(evil), 10, address(token), 1, user, 0), block.timestamp);
        vm.stopPrank();
    }

    function test_revert_withoutApproval() public {
        usdg.mint(user, 100e6);
        vm.prank(user);
        vm.expectRevert(IntentRouter.TransferFailed.selector);
        router.execute(_swap(address(usdg), 100e6, address(token), 0, user), "", _inputs(address(usdg), 100e6, address(token), 1, user, 0), block.timestamp);
    }

    // ---- fuzz ----------------------------------------------------------------------------------

    function testFuzz_ethIn(uint96 amountIn, uint96 pay, uint96 minOut, uint96 refundSeed) public {
        vm.assume(amountIn > 0 && amountIn <= 100 ether);
        uint256 refund = uint256(refundSeed) % (uint256(amountIn) + 1);
        vm.deal(user, amountIn);
        bytes[] memory inputs = _inputs(ETH, amountIn - refund, address(token), pay, MSG_SENDER, refund);
        vm.prank(user);
        if (pay < minOut) {
            vm.expectRevert(abi.encodeWithSelector(IntentRouter.InsufficientOutput.selector, pay, minOut));
            router.execute{value: amountIn}(_swap(ETH, amountIn, address(token), minOut, user), "", inputs, block.timestamp);
        } else {
            uint256 out = router.execute{value: amountIn}(_swap(ETH, amountIn, address(token), minOut, user), "", inputs, block.timestamp);
            assertEq(out, pay);
            assertEq(user.balance, refund);
            _assertEmpty();
        }
    }
}
